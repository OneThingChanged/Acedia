type VoicePeer = {id:string;name:string};
export function mountVoicePanel(options:{
  root:HTMLElement; button:HTMLButtonElement; input:HTMLTextAreaElement; workerUrl:string;
  remote?:boolean; insert:(text:string)=>void|string; changed:(busy:boolean)=>void;
  transcribe:(request:{pcm:string;model:string})=>Promise<{text:string}>;
  peers:()=>Promise<VoicePeer[]>; draft:(id:string,message:string,current:()=>boolean)=>boolean|Promise<boolean>;
}):{toggle():void;configure():void;cancel():void;destroy():void;readonly busy:boolean};
