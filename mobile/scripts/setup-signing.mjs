import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import {
  findKeytool,
  initializeWindowsSigningCredential,
  loadSigningEnvironment,
  mobileRoot,
  readCertificateSha256,
  runKeytool,
  signingEnvPath,
  signingPublicMetadataPath,
  writeSigningFiles,
} from "./signing-config.mjs";

if (process.argv.includes("--windows-vault")) {
  if (fs.existsSync(signingEnvPath) || process.env.MULTIAGENT_ANDROID_KEYSTORE_PASSWORD || process.env.MULTIAGENT_ANDROID_KEYSTORE_PATH) {
    console.error("The signing environment already specifies a credential. Run setup without --windows-vault to use it.");
    process.exit(2);
  }
  initializeWindowsSigningCredential();
}
const config = loadSigningEnvironment();
if (!config.passwordFromWindows && !fs.existsSync(signingEnvPath)) {
  console.error(`Create ${path.relative(mobileRoot, signingEnvPath)} and enter the signing password first.`);
  process.exit(2);
}
if (
  config.storePassword.length < 20
  || /^(replace|change|password)/i.test(config.storePassword)
) {
  console.error("MULTIAGENT_ANDROID_KEYSTORE_PASSWORD must be a real password of at least 20 characters.");
  process.exit(2);
}
if (config.keyPassword !== config.storePassword) {
  console.error("The local PKCS12 setup expects the key password to match the keystore password.");
  process.exit(2);
}
const relativeKeystore = path.relative(mobileRoot, config.keystorePath);
const keystoreInsideRepository = relativeKeystore === ""
  || (!relativeKeystore.startsWith(`..${path.sep}`) && relativeKeystore !== ".." && !path.isAbsolute(relativeKeystore));
if (keystoreInsideRepository) {
  console.error("The release keystore must be stored outside the repository.");
  process.exit(2);
}

const keytool = findKeytool();
const recordedCertificate = config.passwordFromWindows && fs.existsSync(signingPublicMetadataPath)
  ? JSON.parse(fs.readFileSync(signingPublicMetadataPath, "utf8")).certificateSha256 : null;
if (!fs.existsSync(config.keystorePath)) {
  if (recordedCertificate) throw new Error("The recorded release keystore is missing. Restore the signing backup before continuing.");
  fs.mkdirSync(path.dirname(config.keystorePath), { recursive: true, mode: 0o700 });
  const temporary = path.join(path.dirname(config.keystorePath), `pending-${randomUUID()}.p12`);
  try {
    runKeytool(keytool, [
      "-genkeypair",
      "-noprompt",
      "-storetype", "PKCS12",
      "-keystore", temporary,
      "-alias", config.keyAlias,
      "-keyalg", "RSA",
      "-keysize", "4096",
      "-validity", "36500",
      "-dname", "CN=MultiAgent,O=OneThingChanged,C=KR",
      "-storepass:env", "MULTIAGENT_ANDROID_KEYSTORE_PASSWORD",
      "-keypass:env", "MULTIAGENT_ANDROID_KEY_PASSWORD",
    ], { inherit: true });
    try { fs.copyFileSync(temporary, config.keystorePath, fs.constants.COPYFILE_EXCL); }
    catch (error) { if (error.code !== "EEXIST") throw error; }
  } finally {
    if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
  }
}

const certificateSha256 = readCertificateSha256(keytool, config);
if (recordedCertificate && recordedCertificate !== certificateSha256) {
  throw new Error("The release keystore does not match the recorded signing certificate. Restore the matching key.");
}
writeSigningFiles(config, certificateSha256);
console.log(`[android-signing] ready: ${config.keystorePath}`);
console.log(`[android-signing] certificate: ${certificateSha256.slice(0, 12)}…`);
if (config.passwordFromWindows) console.log("[android-signing] password saved in Windows Credential Manager as Acedia Android Release Signing.");
