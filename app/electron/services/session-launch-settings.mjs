import { randomUUID } from 'node:crypto';
import { normalizeQwenLocalModel, sameQwenLocalModel } from '../shared/qwen-local-model.mjs';
import { probeQwenLocalModel } from './qwen-local-model.mjs';

const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });
const dangerousTools = new Set(['codex', 'claude', 'qwen', 'agy']);

// Launch settings are saved by the coordinator, never by typing into a CLI.
// Success requires a durable snapshot acknowledgement; it does not restart a
// running process or imply that its current permission policy has changed.
export class SessionLaunchSettings {
  constructor({ agentFor, active, dispatch, verifySaved, qwenAutoStartConfigured = () => false, timeoutMs = 15000, idFactory = randomUUID }) {
    Object.assign(this, { agentFor, active, dispatch, verifySaved, qwenAutoStartConfigured, timeoutMs, idFactory });
    this.pending = new Map();
  }
  read(id) {
    const agent = this.agentFor(id);
    if (!agent) throw fail('세션을 찾을 수 없습니다.', 404);
    const supportsDangerous = dangerousTools.has(agent.aiToolId) && !agent.sshHostId;
    const localQwen = agent.aiToolId === 'qwen' && !agent.sshHostId;
    const qwenLocalModel = localQwen ? normalizeQwenLocalModel(agent.qwenLocalModel) : null;
    return { sessionId: id, aiToolId: agent.aiToolId, dangerous: agent.dangerous === true,
      supportsDangerous, canEdit: supportsDangerous && !agent.detached,
      ...(localQwen ? { qwenLocalModel, qwenLocalModelAutoStart: !!qwenLocalModel && this.qwenAutoStartConfigured(qwenLocalModel) } : {}),
      active: this.active(id), appliesOn: 'next_start' };
  }
  handle(body) {
    try {
      if (!body || typeof body !== 'object' || Array.isArray(body)
        || Object.keys(body).some(key => !['sessionId', 'dangerous', 'expectedDangerous', 'qwenLocalModel', 'expectedQwenLocalModel', 'probeQwenLocalModel'].includes(key))) throw fail('지원하지 않는 세션 설정입니다.');
      const id = body.sessionId;
      if (typeof id !== 'string' || !id.trim() || id.length > 256 || /[\x00-\x1f]/.test(id)) throw fail('정확한 세션 ID가 필요합니다.');
      const current = this.read(id);
      const localModel = Object.hasOwn(body, 'qwenLocalModel');
      const dangerous = Object.hasOwn(body, 'dangerous');
      if (Object.hasOwn(body, 'probeQwenLocalModel')) {
        if (body.probeQwenLocalModel !== true || Object.keys(body).length !== 2) throw fail('연결 확인과 설정 변경은 별도 요청으로 실행하세요.');
        if (!current.qwenLocalModel) throw fail('저장된 Qwen 로컬 모델 설정이 필요합니다.', 409);
        return probeQwenLocalModel(current.qwenLocalModel).then(connection => ({ ...current, connection }));
      }
      if (localModel && dangerous || Object.hasOwn(body, 'expectedQwenLocalModel') !== localModel
        || Object.hasOwn(body, 'expectedDangerous') !== dangerous) throw fail('한 개의 변경과 조회한 기존 값을 함께 지정하세요.');
      if (!localModel && !dangerous) {
        return Promise.resolve(current);
      }
      if (this.agentFor(id).detached) throw fail('분리된 작업창의 세션은 기본 작업창으로 가져온 뒤 변경하세요.', 409);
      const changed = () => fail('실행 옵션이 변경되었습니다. 현재 설정을 다시 조회하세요.', 409);
      let settings;
      if (localModel) {
        if (!Object.hasOwn(current, 'qwenLocalModel')) throw fail('로컬 Qwen 세션을 선택하세요.', 409);
        const config = normalizeQwenLocalModel(body.qwenLocalModel), expected = normalizeQwenLocalModel(body.expectedQwenLocalModel);
        if ((!config && body.qwenLocalModel !== null) || (!expected && body.expectedQwenLocalModel !== null)) throw fail('로컬 서버 주소와 모델 ID를 확인하세요.');
        if (!sameQwenLocalModel(current.qwenLocalModel, expected) && !sameQwenLocalModel(current.qwenLocalModel, config)) throw changed();
        settings = { qwenLocalModel: config, expectedQwenLocalModel: expected };
      } else {
        if (typeof body.dangerous !== 'boolean' || typeof body.expectedDangerous !== 'boolean') throw fail('dangerous와 조회한 expectedDangerous 불리언이 필요합니다.');
        if (!current.supportsDangerous) throw fail('로컬 Codex, Claude, Qwen 또는 Antigravity 세션을 선택하세요.', 409);
        if (current.dangerous !== body.expectedDangerous && current.dangerous !== body.dangerous) throw changed();
        settings = { dangerous: body.dangerous, expectedDangerous: body.expectedDangerous };
      }
      if ([...this.pending.values()].some(item => item.id === id)) throw fail('이 세션의 실행 옵션을 저장 중입니다.', 409);
      const requestId = this.idFactory();
      const payload = { requestId, id, aiToolId: current.aiToolId, ...settings };
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => this.reject(requestId, fail('설정 저장 응답 시간이 초과되었습니다. 다시 조회해 저장 상태를 확인하세요.', 504)), this.timeoutMs);
        this.pending.set(requestId, { ...payload, resolve, reject, timer });
        try {
          if (this.dispatch(payload) === false) this.reject(requestId, fail('설정을 저장할 데스크톱 창이 준비되지 않았습니다.', 503));
        } catch (error) { this.reject(requestId, error); }
      });
    } catch (error) { return Promise.reject(error); }
  }
  reject(requestId, error) {
    const item = this.pending.get(requestId);
    if (!item) return false;
    clearTimeout(item.timer); this.pending.delete(requestId); item.reject(error);
    return true;
  }
  async complete(result) {
    const item = this.pending.get(result.requestId);
    if (!item || item.id !== result.id || item.completing) return false;
    item.completing = true;
    if (!result.ok) return this.reject(result.requestId, fail(String(result.error || '설정을 저장하지 못했습니다.'), result.statusCode || 409));
    try {
      await this.verifySaved(item);
      if (this.pending.get(result.requestId) !== item) return false;
      const saved = { ...this.read(item.id), ...(Object.hasOwn(item, 'qwenLocalModel')
        ? { qwenLocalModel: item.qwenLocalModel } : { dangerous: item.dangerous }), saved: true };
      clearTimeout(item.timer); this.pending.delete(result.requestId);
      item.resolve(saved);
      return true;
    } catch (error) { return this.reject(result.requestId, error); }
  }
  close() {
    for (const requestId of this.pending.keys()) this.reject(requestId, fail('앱이 종료되었습니다. 저장 상태를 다시 확인하세요.', 503));
  }
}
