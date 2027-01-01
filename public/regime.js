// Public regime data is rendered by intelligence.js. Keep legacy device records untouched.
const $=s=>document.querySelector(s)
const theme=$('#theme')
function setTheme(dark) {
  document.documentElement.dataset.theme=dark?'dark':'light'
  theme.querySelector('use').setAttribute('href',dark?'#sun':'#moon')
  theme.title=dark?'라이트 모드':'다크 모드'
  theme.setAttribute('aria-label',theme.title)
  $('meta[name="theme-color"]').content=dark?'#0e151e':'#f5f7f9'
}
try { setTheme(localStorage.getItem('quantport.theme')!=='light') } catch { setTheme(true) }
theme.onclick=()=>{
  setTheme(document.documentElement.dataset.theme!=='dark')
  try {localStorage.setItem('quantport.theme',document.documentElement.dataset.theme)} catch {}
}
