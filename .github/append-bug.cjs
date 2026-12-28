const fs = require('node:fs')
const separator = '='.repeat(52)
function append(log, issue) {
  if (!issue.body?.startsWith('<!-- compass-report-v1 -->') || !/^\[COMPASS\] /.test(issue.title)) return log
  const link = 'GitHub · '+issue.html_url
  if (log.split(/\r?\n/).includes(link)) return log
  let number = 1
  for (const match of log.matchAll(/^БАГ №(\d+)$/gm)) number = Math.max(number, Number(match[1])+1)
  // Indent untrusted text so it cannot forge a report header or an issue link.
  const quote = text => text.replace(/[\u0000-\u0009\u000b-\u001f\u007f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g,'').trim().split('\n').map(s=>'  '+s).join('\n')
  return log.trimEnd()+'\n\n'+[separator,'БАГ №'+number,issue.created_at,link,'',
    quote(issue.title.slice(10)),quote(issue.body.slice('<!-- compass-report-v1 -->'.length,16000)),separator,''].join('\n')
}
module.exports = append
if (require.main === module) {
  const {issue} = JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH,'utf8'))
  const log = fs.existsSync('bug.txt') ? fs.readFileSync('bug.txt','utf8') : ''
  const updated = append(log, issue)
  if (log !== updated) fs.writeFileSync('bug.txt',updated)
}
