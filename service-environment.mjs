// Loaded first by the Render entry point, before modules that capture process.env.
// The platform's secret configuration is unchanged; the running service removes
// the generic alias so a legacy feed or its warm-up cannot pick up this credential.
let processControlKey
function isolateProcessKey() {
  if (process.env.BENCHMARK_FSC_CONTROL_ONLY === '1' && Object.hasOwn(process.env,'DATA_GO_KR_KEY')) {
    processControlKey = process.env.DATA_GO_KR_KEY
    delete process.env.DATA_GO_KR_KEY
  }
}
isolateProcessKey()

export function serviceEnvironments(input) {
  if (input.BENCHMARK_FSC_CONTROL_ONLY !== '1') return {general:input,benchmark:input}
  if (input === process.env) isolateProcessKey()
  const {DATA_GO_KR_KEY, BENCHMARK_FSC_CONTROL_KEY, ...general} = input
  const controlKey = BENCHMARK_FSC_CONTROL_KEY ?? DATA_GO_KR_KEY ?? (input === process.env ? processControlKey : undefined)
  return {general,benchmark:{...general,BENCHMARK_FSC_CONTROL_KEY:controlKey}}
}
