param(
    [Parameter(Mandatory)] [ValidateSet('Read', 'Initialize')] [string] $Action,
    [switch] $RequireExisting
)

$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;

public static class AcediaSigningCredential {
    private const string Target = "Acedia Android Release Signing";
    private const int GenericCredential = 1;
    private const int PersistLocally = 2;
    private const int NotFound = 1168;

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct Credential {
        public uint Flags;
        public uint Type;
        public string TargetName;
        public string Comment;
        public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten;
        public uint CredentialBlobSize;
        public IntPtr CredentialBlob;
        public uint Persist;
        public uint AttributeCount;
        public IntPtr Attributes;
        public string TargetAlias;
        public string UserName;
    }

    [DllImport("advapi32.dll", EntryPoint = "CredReadW", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool CredRead(string target, int type, int flags, out IntPtr value);
    [DllImport("advapi32.dll", EntryPoint = "CredWriteW", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool CredWrite(ref Credential value, uint flags);
    [DllImport("advapi32.dll")]
    private static extern void CredFree(IntPtr value);

    public static string Read() {
        IntPtr pointer;
        if (!CredRead(Target, GenericCredential, 0, out pointer)) {
            int error = Marshal.GetLastWin32Error();
            if (error == NotFound) return null;
            throw new Win32Exception(error);
        }
        try {
            Credential entry = (Credential) Marshal.PtrToStructure(pointer, typeof(Credential));
            if (entry.CredentialBlobSize == 0 || entry.CredentialBlobSize % 2 != 0)
                throw new InvalidOperationException("The Acedia signing credential is invalid.");
            return Marshal.PtrToStringUni(entry.CredentialBlob, (int) entry.CredentialBlobSize / 2);
        } finally { CredFree(pointer); }
    }

    public static void Create() {
        byte[] random = new byte[36];
        using (RandomNumberGenerator generator = RandomNumberGenerator.Create()) generator.GetBytes(random);
        byte[] secret = Encoding.Unicode.GetBytes(Convert.ToBase64String(random));
        IntPtr buffer = Marshal.AllocHGlobal(secret.Length);
        try {
            Marshal.Copy(secret, 0, buffer, secret.Length);
            Credential entry = new Credential {
                Type = GenericCredential, TargetName = Target, UserName = "multiagent",
                Comment = "Password for the Acedia Android release PKCS#12 keystore",
                CredentialBlobSize = (uint) secret.Length, CredentialBlob = buffer, Persist = PersistLocally
            };
            if (!CredWrite(ref entry, 0)) throw new Win32Exception(Marshal.GetLastWin32Error());
        } finally {
            Array.Clear(random, 0, random.Length);
            Array.Clear(secret, 0, secret.Length);
            Marshal.Copy(secret, 0, buffer, secret.Length);
            Marshal.FreeHGlobal(buffer);
        }
    }
}
'@

if ($Action -eq 'Read') {
    $saved = [AcediaSigningCredential]::Read()
    if ($null -eq $saved) { exit 3 }
    [Console]::Write($saved)
} else {
    $lock = [System.Threading.Mutex]::new($false, 'Local\AcediaAndroidReleaseSigning')
    try {
        if (-not $lock.WaitOne(10000)) { throw 'The Android signing entry is currently being set up.' }
        try {
            if ($null -eq [AcediaSigningCredential]::Read()) {
                if ($RequireExisting) { exit 3 }
                [AcediaSigningCredential]::Create()
            }
        } finally { $lock.ReleaseMutex() }
    } finally { $lock.Dispose() }
}
