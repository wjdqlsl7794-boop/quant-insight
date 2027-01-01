import { readFile, mkdir, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

// Each schedule slot can launch at most one successful request, including after a cold start.
export function slot(date) {
  const day = 86400000, kst = date.getTime() + 9 * 3600000
  const start = Math.floor(kst / day) * day
  for (let d = start; d >= start - 2 * day; d -= day) {
    const weekday = new Date(d).getUTCDay()
    if (!weekday) continue
    for (const minute of (weekday === 6 ? [500] : [815, 500])) {
      if (d + minute * 60000 <= kst) return d + minute * 60000 - 9 * 3600000
    }
  }
}

export async function marketStore({ load, directory, clock = () => new Date() }) {
  let snapshot, error, running, attempt = -Infinity
  const filename = directory && join(directory, 'market.json')
  if (filename) {
    try {
      const old = JSON.parse(await readFile(filename, 'utf8'))
      if (old.stocks?.length && /^\d{4}-\d{2}-\d{2}$/.test(old.asOf) &&
          Date.parse(old.fetchedAt) <= clock().getTime() && ['KRX','FSC'].includes(old.source)) snapshot = old
    } catch (e) {
      if (e.code !== 'ENOENT') console.warn('snapshot_read_failed')
    }
  }

  async function collect(now) {
    try {
      const next = await load(now)
      if (!next?.stocks?.length || !next.asOf || !Number.isFinite(Date.parse(next.fetchedAt)) ||
          (snapshot && next.asOf < snapshot.asOf)) throw Object.assign(new Error(), { code: 'EMPTY' })
      if (filename) {
        await mkdir(directory, {recursive: true, mode: 0o700})
        await writeFile(filename + '.new', JSON.stringify(next), {mode: 0o600})
        await rename(filename + '.new', filename)
      }
      snapshot = next
      error = null
      console.info('market_updated', next.source, next.asOf, next.stocks.length)
    } catch (e) {
      error = ['AUTH','SETUP','EMPTY','UPSTREAM'].includes(e.code) ? e.code : 'UPDATE'
      console.warn('market_update_failed', error)
    }
  }

  return {
    peek() {
      return {snapshot, error}
    },
    async get(force = false) {
      const now = clock(), t = now.getTime()
      const due = !snapshot || Date.parse(snapshot.fetchedAt) < slot(now)
      if (!running && (due || force || error) && (t - attempt >= (force ? 60000 : 600000) || attempt < slot(now))) {
        attempt = t
        running = collect(now).finally(() => { running = undefined })
      }
      if (running) await running
      return {snapshot, error, checkedAt: Number.isFinite(attempt) ? new Date(attempt).toISOString() : snapshot?.fetchedAt}
    }
  }
}
