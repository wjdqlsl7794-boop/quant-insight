import {readFile,writeFile} from 'node:fs/promises'
const read = name => readFile(new URL('./public/'+name,import.meta.url),'utf8')
const icon = 'data:image/svg+xml;base64,' + Buffer.from(await read('logo.svg')).toString('base64')
const js = (await read('model.js')).replace(/^export /gm,'') + '\n' +
  (await read('app.js')).replace(/^import .+$/m,'')
const styles = await read('ui.css')
const html = (await read('index.html')).replaceAll('/logo.svg',icon)
  .replace('<link rel="stylesheet" href="/ui.css">',()=>'<style>'+styles+'</style>')
  .replace('<script src="/app.js" type="module"></script>', '')
  .replace('</body>',()=>'<script type="module">'+js.replaceAll("location.protocol==='file:'","true")+'</script></body>')
await writeFile(process.argv[2] || 'Port-Preview.html',html)
