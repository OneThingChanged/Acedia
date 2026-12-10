import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { stripVTControlCharacters } from 'node:util';
import { submitPtyMessage } from '../electron/services/pty-submit.mjs';
import { LocalDashboardService } from '../electron/services/web-services.mjs';
import { remoteAttachmentMessage } from '../electron/shared/remote-attachments.mjs';

const require = createRequire(import.meta.url);
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const marker = 'REMOTE_IMAGE_SUBMIT_PROBE';
if (!process.versions.electron) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'acedia-remote-image-'));
  const env = {...process.env}; delete env.ELECTRON_RUN_AS_NODE;
  try {
    await new Promise((resolve,reject) => {
      const child = spawn(require('electron'), [fileURLToPath(import.meta.url), base], {env,windowsHide:true,stdio:'inherit'});
      const timer = setTimeout(()=>child.kill(),30000);
      child.on('error',reject);
      child.on('exit',code=>{clearTimeout(timer); code===0 ? resolve() : reject(new Error('Remote image submission smoke failed'));});
    });
  } finally {
    assert.equal(path.dirname(path.resolve(base)), path.resolve(os.tmpdir()));
    assert.ok(path.basename(base).startsWith('acedia-remote-image-'));
    fs.rmSync(base,{recursive:true,maxRetries:5,retryDelay:200});
  }
} else {
  const {app} = require('electron');
  const pty = require('node-pty');
  const base = process.argv[2];
  const home = path.join(base,'codex-home'); fs.mkdirSync(home);
  app.setPath('userData',path.join(base,'electron'));
  void app.whenReady().then(async()=>{
    let terminal, dashboard, modelPrompt, enters = 0, output = '';
    const mock = http.createServer((req,res)=>{
      let body = '';
      req.on('data',chunk=>{body += chunk;});
      req.on('end',()=>{
        if (!req.url.endsWith('/responses')) {
          res.writeHead(200, {'content-type':'application/json'});
          res.end('{"models":[]}');
          return;
        }
        if (req.method==='POST' && body.includes(marker)) {
          const { input = [] } = JSON.parse(body);
          modelPrompt ??= input.filter(item => item.role === 'user').flatMap(item => item.content || [])
            .find(item => item.type === 'input_text' && item.text.startsWith(marker))?.text;
        }
        res.writeHead(400,{'content-type':'application/json'});
        res.end(JSON.stringify({error:{message:'Local smoke only; no model invoked',type:'invalid_request_error'}}));
      });
    });
    let failed;
    try {
      await new Promise(resolve=>mock.listen(0,'127.0.0.1',resolve));
      fs.writeFileSync(path.join(home,'config.toml'),
        `model = "gpt-5.4"\nmodel_provider = "probe"\ncheck_for_update_on_startup = false\n[analytics]\nenabled = false\n[windows]\nsandbox = "unelevated"\n[model_providers.probe]\nname = "Probe"\nbase_url = "http://127.0.0.1:${mock.address().port}/v1"\nwire_api = "responses"\nrequires_openai_auth = false\n[projects.${JSON.stringify(base)}]\ntrust_level = "trusted"\n`);
      const found = spawnSync('where.exe',['codex.exe'],{encoding:'utf8',windowsHide:true});
      const codex = (found.stdout || '').split(/\r?\n/).find(file=>file && fs.existsSync(file) && !/WindowsApps/i.test(file));
      assert.ok(codex,'Install Codex CLI before running this optional integration smoke.');
      const env = {...process.env,CODEX_HOME:home,TERM:'xterm-256color'};
      for (const key of Object.keys(env)) if (/API_KEY|ACCESS_TOKEN|AUTH_TOKEN|OTEL_/.test(key)) delete env[key];
      terminal = pty.spawn(codex,['--no-daemon','--disable','plugins','--no-alt-screen','--sandbox','read-only','--ask-for-approval','never'],{cwd:base,env,cols:120,rows:35,useConpty:true});
      terminal.onData(data=>{
        output = (output + data).slice(-100000);
        if(data.includes('\x1b[6n')) terminal.write('\x1b[1;1R');
        if(data.includes('\x1b[c')) terminal.write('\x1b[?1;2c');
      });
      const readyDeadline = Date.now()+12000;
      while(!output.includes('Ask Codex to do anything') && Date.now()<readyDeadline) await delay(50);
      assert.ok(output.includes('Ask Codex to do anything'),'Isolated Codex composer did not become ready.');
      await delay(1000);
      const adapter = {onData:fn=>terminal.onData(fn),write(value){if(value==='\r') enters++;terminal.write(value);}};
      dashboard = new LocalDashboardService({title:'Smoke',defaultPort:0,baseDir:path.join(base,'remote'),configName:'smoke.json',
        stateProvider:()=>({}),providers:{submitPty:(_id,message)=>submitPtyMessage({ptyProcess:adapter,message})}});
      const {url} = await dashboard.start();
      const post = (route,body)=>fetch(url+route,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
      const images = [];
      for (const name of ['첫 이미지.png', '다음 이미지.png']) {
        const uploaded = await post('/api/attachment',{id:'probe',name,type:'image/png',
          data:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='});
        assert.equal(uploaded.status,201);
        images.push(await uploaded.json());
      }
      const message = remoteAttachmentMessage(`${marker} [Image2] 확인해줘\n다음 줄은 [Image1] 비교`, images);
      const body = {id:'probe',requestId:`${Date.now()}-0123456789abcdef`,message};
      const submitted = await post('/api/session/submit', body);
      assert.equal(submitted.status, 200, await submitted.text());
      const deadline = Date.now()+7000;
      while(!modelPrompt && Date.now()<deadline) await delay(50);
      assert.ok(modelPrompt,'Composer received the image message but did not initiate a model request.');
      assert.equal(modelPrompt.replace(/\r\n|\r/g, '\n'), message);
      assert.equal((await post('/api/session/submit',body)).status,200);
      assert.equal(enters,1,'HTTP retry must not send another Enter.');
      console.log('Remote image smoke passed: both inline references reached the loopback Codex model request in order with one Enter.');
    } catch(error) { failed=error; }
    finally {
      await dashboard?.stop();
      mock.closeAllConnections(); await new Promise(resolve=>mock.close(resolve));
      if(terminal){
        const exited = new Promise(resolve=>terminal.onExit(resolve));
        try { process.kill(terminal.pid); } catch {}
        await Promise.race([exited,delay(2000)]);
      }
      if(failed) console.error(failed.message, stripVTControlCharacters(output).slice(-1200));
      app.exit(failed ? 1 : 0);
    }
  });
}
