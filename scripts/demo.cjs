const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { mkWorld } = require('../tests/mock-sheets');
const root = path.resolve(__dirname, '..');
const world = mkWorld({ sheets: {}, tokens: { demo: { sub: 'demo-admin', name: 'แอดมินเดโม', exp: Math.floor(Date.now()/1000) + 86400 } } });
const ctx = vm.createContext(world.globals);
for (const file of fs.readdirSync(path.join(root, 'backend')).filter(f => f.endsWith('.gs'))) {
    vm.runInContext(fs.readFileSync(path.join(root, 'backend', file), 'utf8'), ctx);
}
ctx.initialSetup();
for (const row of world.sheets.Settings.rows) {
    if (row[0] === 'LINE_CHANNEL_ID') row[1] = 'demo';
    if (row[0] === 'ADMIN_LINE_IDS') row[1] = 'demo-admin';
}
const names = ['แอดมินเดโม','มิว','ต้น','ฟ้า','นัท','เมย์'];
names.forEach((name, i) => world.sheets.Users.appendRow(['D'+i, name, ['M','H','B'][i%3], '', new Date(), i ? '' : 'demo-admin']));
for (const [i, label] of ['สนามเดโม · คอร์ดฟรี', 'สนามเดโม · รอบถัดไป'].entries()) {
    const date = new Date(Date.now() + i * 86400000);
    const sid = 'DEMO' + (i+1);
    world.sheets.Sessions.appendRow([sid, date, ctx.sessionTypeForDate(date), label, 'Open', i ? 200 : 0]);
    names.slice(1).forEach((name,j) => world.sheets.Registrations.appendRow([date,sid,'D'+(j+1),'All',false,'Unpaid']));
}
const sdk = '<script>window.liff={init:async()=>{},isLoggedIn:()=>true,getIDToken:()=>"demo",getDecodedIDToken:()=>({sub:"demo-admin",exp:Date.now()/1000+3600}),isApiAvailable:()=>false}</script>';
const realtime = process.env.BADMINTON_FIRESTORE_DEMO === '1';
const bundle = realtime && require('esbuild').buildSync({ entryPoints: [path.join(root, 'demo/firestore/board.js')], bundle: true, minify: true, write: false }).outputFiles[0].contents;
const app = fs.readFileSync(path.join(root,'_site','index.html'),'utf8')
    .replace(/https:\/\/script\.google\.com\/macros\/s\/[^"]+?\/exec/g, '/api')
    .replace(/<script[^>]+src="https:\/\/static\.line-scdn\.net[^"]+"[^>]*><\/script>/, sdk + (realtime ? '<script src="/board.js"></script>' : ''))
    .replace(/https:\/\/cdnjs\.cloudflare\.com\/ajax\/libs\/(react(?:-dom)?)\/18\.3\.1\/umd\/([^"]+)/g, '/assets/$2')
    .replace('<div id="root">','<div style="text-align:center;background:#123d32;color:white;padding:4px">เดโมในเครื่อง · ข้อมูลจำลอง · บัญชีแอดมิน</div><div id="root">');
http.createServer(async (req,res) => {
    res.setHeader('Cache-Control','no-store');
    if (realtime && req.url === '/board.js') {
        res.setHeader('Content-Type', 'text/javascript');
        return res.end(bundle);
    }
    if (req.method === 'GET' && req.url === '/') {
        res.setHeader('Content-Type','text/html; charset=utf-8');
        return res.end(app);
    }
    if (['/assets/react.production.min.js','/assets/react-dom.production.min.js'].includes(req.url)) {
        res.setHeader('Content-Type','text/javascript');
        return fs.createReadStream(path.join(root, 'node_modules', path.basename(req.url).split('.')[0], 'umd', path.basename(req.url))).pipe(res);
    }
    if (req.method === 'POST' && req.url === '/api') {
        res.setHeader('Content-Type','application/json');
        try {
            let body = '';
            for await (const chunk of req) body += chunk;
            return res.end(ctx.doPost({postData:{contents:body}}).text);
        } catch (err) { return res.end(JSON.stringify({status:'error',message:err.message})); }
    }
    res.writeHead(404).end();
}).listen(Number(process.env.BADMINTON_DEMO_PORT || 4176), '127.0.0.1');
