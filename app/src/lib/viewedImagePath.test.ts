import { expect, it } from 'vitest';
import { viewedImagePaths } from './viewedImagePath';

it('recovers original image paths from direct Codex view_image calls without guessing from unrelated text', () => {
  expect(viewedImagePaths([
    { role: 'assistant', kind: 'tool-call', name: 'view_image', input: { path: 'K:/Client/Saved/Reports/20261007/desktop-times.png' } },
    { role: 'assistant', kind: 'tool-call', name: 'functions.view_image', input: JSON.stringify({ path: 'K:\\Client\\Saved\\Reports\\20261007\\desktop-times.png' }) },
    { role: 'assistant', kind: 'text', text: 'Unrelated desktop-times.png' },
  ], 'desktop-times.png')).toEqual(['K:\\Client\\Saved\\Reports\\20261007\\desktop-times.png']);
});

it('keeps different locations distinguishable instead of silently choosing a duplicate basename', () => {
  const blocks = ['K:/Reports/desktop-times.png', 'K:/Other/desktop-times.png'].map(path => ({ role: 'assistant' as const, kind: 'tool-call' as const, name: 'view_image', input: { path } }));
  expect(viewedImagePaths(blocks, 'desktop-times.png')).toHaveLength(2);
  expect(viewedImagePaths(blocks, 'desktop-slider.png')).toEqual([]);
});

const execBlock = (input: string) => ({ role:'assistant' as const, kind:'tool-call' as const, name:'exec', input });
const helper = (dir: string) => execBlock("store('images',`async(...files)=>{for(let f of files)image((await tools.view_image({path:\"" + dir + "/\"+f+\".png\"})).image_url)}`)");
const invocation = execBlock("await eval(load('images'))('FoeSweep-ice','FoeSweep-fire')");

it('resolves names from stored Codex image helpers regardless of page order', () => {
  const def = helper('G:/Project/QA/PiWikiGraphics');
  expect(viewedImagePaths([invocation,def], 'FoeSweep-fire.png', 'G:\\Project')).toEqual(['G:/Project/QA/PiWikiGraphics/FoeSweep-fire.png']);
  expect(viewedImagePaths([def,invocation], 'FoeSweep-ice.png', 'G:/Project')).toHaveLength(1);
  expect(viewedImagePaths([def,invocation], 'FoeSweep-ice.jpg', 'G:/Project')).toEqual([]);
  expect(viewedImagePaths([def,invocation], 'FoeSweep.png', 'G:/Project')).toEqual([]);
  expect(viewedImagePaths([def,execBlock("await eval(load('other'))('FoeSweep-fire')")], 'FoeSweep-fire.png', 'G:/Project')).toEqual([]);
});
it('keeps nested image hints within the workspace and preserves ambiguity', () => {
  const direct = execBlock('image(await tools.view_image({path:"QA/FoeSweep-fire.png"}))');
  const outside = [helper('G:/Project2'), helper('G:/Project/../Other'), invocation];
  expect(viewedImagePaths(outside, 'FoeSweep-fire.png', 'G:/Project')).toEqual([]);
  expect(viewedImagePaths([...outside,direct,helper('G:/Project/Other')], 'FoeSweep-fire.png', 'G:/Project')).toHaveLength(2);
});
