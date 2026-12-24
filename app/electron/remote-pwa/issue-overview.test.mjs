import { expect, it } from 'vitest';
import { columns, dashboard, filteredItems, initialSelection, pageSize, settings, setup, states } from './issue-overview.js';

const projects = [{id:'a',name:'Acedia'}, {id:'pi',name:'Project Pi'}];
const managed = [projects[0],{...projects[1],enabled:true}];
const members = [{id:'dev',name:'PI_개발',aiToolId:'codex'}, {id:'art',name:'아트',aiToolId:'claude'}];
const limits = {auto:true,workers:['art'],maxParallel:4};
const items = Object.keys(states).map((state,id)=>({
  id:id+1,state,title:'Build '+id,priority:'normal',epic:id<4?'A':'B',assignee:id%2?'dev':null,
}));
const name = id => id || '미배정';

it('does not silently choose the first project when there is no context', () => {
  expect(initialSelection(projects)).toBe('');
  expect(initialSelection(managed)).toBe('pi');
  expect(initialSelection(managed,'missing','a')).toBe('a');
  expect(initialSelection(managed,'pi','a')).toBe('pi');
  expect(initialSelection(managed.map(p=>({...p,enabled:true})))).toBe('');
  expect(setup(projects,'',[])).toContain('data-op="enable" disabled');
  expect(setup(managed,'a',members)).toContain('label="관리 중"');
});
it('offers one primary action on an empty board and keeps disabling in settings', () => {
  const html = dashboard(managed,'pi',{items:[],members,limits},{});
  expect(html.match(/data-op="new"/g)).toHaveLength(1);
  expect(html).not.toContain('data-op="disable"');
  const form = settings({members,limits},'Project Pi');
  expect(form).toContain('data-op="disable"');
  expect(form).toContain('data-worker value="art" checked');
  expect(form).not.toContain('data-worker value="dev" checked');
});
it('renders all eight states exactly once in four groups and escapes project content', () => {
  const html = columns(items,name,'',[]);
  expect(html.match(/data-lane=/g)).toHaveLength(4);
  for (const item of items) {
    expect(html.split('data-state="'+item.state+'"')).toHaveLength(2);
    expect(html.split('data-id="'+item.id+'"')).toHaveLength(2);
  }
  expect(columns([{...items[0],title:'<img>',epic:'<img>'}],()=>'<img>','',[])).not.toContain('<img>');
});
it('combines id, title, state, epic and unassigned filters', () => {
  expect(filteredItems(items,{query:'  BUILD ',epic:'A',state:'waiting',assignee:'-'})).toEqual([items[0]]);
  expect(filteredItems(items,{query:'#2',assignee:'dev'})).toEqual([items[1]]);
  expect(filteredItems(items,{query:'#2',epic:'B'})).toEqual([]);
  expect(columns([],name,'',[])).toContain('필터 초기화');
});
it('limits large lanes and expands just the requested one', () => {
  const list = Array.from({length:100},(_,i)=>({...items[i%2?0:7],id:i+1}));
  const html = columns(list,name,'',[pageSize*2]);
  expect(html.match(/data-id=/g)).toHaveLength(pageSize*3);
  expect(html.match(/data-op="more"/g)).toHaveLength(2);
});
