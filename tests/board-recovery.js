// Exercise the LiveBoard sync handlers with two local caches and one versioned server.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const section = (from, to) => {
    const start = html.indexOf(from);
    const end = html.indexOf(to, start + from.length);
    assert.ok(start >= 0 && end > start);
    return html.slice(start, end);
};
const source = section('const LIVE_EMPTY =', '            const latest = useRef(null)')
    + 'const refresh = board => board;'
    + section('const resolveBoard =', '            const checkin = id')
    + 'return { update, flush, resolveBoard, pendingRef, stRef, conflictRef, pull }; } return LiveBoard;';

const server = { version: 0, state: null };
const clone = data => JSON.parse(JSON.stringify(data));
function mount(cache, offline = false) {
    const hooks = {
        useMemo: fn => fn(),
        useState: value => [typeof value === 'function' ? value() : value, () => {}],
        useRef: current => ({ current }), cacheRead: () => cache.data,
        cacheWrite: (_, data) => { cache.data = clone(data); }, window: { confirm: () => true }
    };
    const render = Function(...Object.keys(hooks), source)(...Object.values(hooks));
    return render({ sessionId: 'demo', api: async (action, payload) => {
        if (offline) throw Error('offline');
        if (action === 'liveGet') return { status: 'success', data: clone(server) };
        if (payload.base_version !== server.version) return { status: 'conflict', data: clone(server) };
        server.version++;
        server.state = clone(payload.state);
        return { status: 'success', data: { version: server.version } };
    } });
}
const tick = () => new Promise(resolve => setImmediate(resolve));
const checkin = (ui, id, at) => ui.update(
    s => ({ ...s, checkins: [...s.checkins, { id, at, left: false }] }), true, { type: 'checkin', id, at });

(async () => {
    const merge = Function(section('function mergeLiveActions', '        function LiveBoard') + 'return mergeLiveActions')();
    const g = { no: 2, teams: [['a','b'],['c','d']], locked: true };
    const remote = { queue: [g], courts: 2 };
    const lock = { type: 'lock', no: 2, teams: JSON.stringify(g.teams), locked: true };
    assert.deepEqual(merge(remote,[lock]), remote);
    assert.deepEqual(merge(remote,[{...lock,locked:false}]), {...remote,queue:[{...g,locked:false}]});
    assert.equal(merge({...remote,queue:[]},[lock]), null);
    assert.equal(merge({...remote,queue:[{...g,teams:[['a','c'],['b','d']]}]},[lock]), null);
    const local = {}, peer = {};
    checkin(mount(local, true), 'alice', 1);
    checkin(mount(peer), 'bob', 2);
    await tick();
    const recovered = mount(local);
    await recovered.flush();
    assert.deepEqual(server.state.checkins.map(c => c.id).sort(), ['alice', 'bob']);
    assert.equal(local.data.dirty, false);
    const reconnect = mount(local, true);
    reconnect.update(s => ({ ...s, courts: 2 }));
    await tick();
    const other = mount(peer);
    await other.pull();
    other.update(s => ({ ...s, ahead: 3 }));
    await tick();
    const conflict = mount(local);
    await conflict.flush();
    assert.equal(local.data.conflict.state.ahead, 3);
    assert.equal(local.data.board.courts, 2);
    const saved = clone(local);
    mount(local).resolveBoard(false);
    await tick();
    assert.equal(local.data.dirty, false);
    assert.equal(local.data.board.ahead, 3);
    mount(saved).resolveBoard(true);
    await tick();
    assert.equal(server.state.courts, 2);
    assert.equal(saved.data.dirty, false);
    // A response was lost after the server committed this very snapshot.
    const lostResponse = { data: { board: clone(server.state), version: server.version - 1, dirty: true } };
    const version = server.version;
    await mount(lostResponse).flush();
    assert.equal(lostResponse.data.dirty, false);
    assert.equal(server.version, version);
    // Older clients kept only the local board and a dirty flag.
    const legacy = { data: { board: { ...clone(server.state), courts: 3 }, version: version - 1, dirty: true } };
    await mount(legacy).flush();
    assert.equal(legacy.data.board.courts, 3);
    assert.equal(legacy.data.conflict.state.courts, 2);
    console.log('Board recovery OK: offline reload, concurrent check-ins, persisted conflicts, both resolutions, lost response and legacy draft');
})().catch(error => { console.error(error); process.exitCode = 1; });
