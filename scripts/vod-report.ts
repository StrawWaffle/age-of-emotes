// VOD balance numbers from a copy of the server's database:
//   npx tsx scripts/vod-report.ts <data dir> [rules] [all|player|cpu]
// The live numbers are also on the admin page (server/admin.ts).
import { openDb } from '../server/db';
import { reportText, vodReport } from '../server/vod-report';
import { VOD_RULES } from '../src/sim/vod';

const [dir = './data', rules = String(VOD_RULES), vs = 'all'] = process.argv.slice(2);
if (vs !== 'all' && vs !== 'player' && vs !== 'cpu') throw new Error('vs is all, player or cpu');
console.log(reportText(vodReport(openDb(dir), Number(rules), vs)));
