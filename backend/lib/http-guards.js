// In-house rate limiting + security headers (no new dependency).

export function securityHeaders(_req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('Cross-Origin-Resource-Policy', 'same-site')
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(self), geolocation=()')
  res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'")
  next()
}

export function rateLimit({ windowMs = 15 * 60 * 1000, max = 100, keyPrefix = 'rl' } = {}) {
  const hits = new Map()
  return (req, res, next) => {
    const now = Date.now()
    if (hits.size > 10000) {
      for (const [key, entry] of hits) if (entry.resetAt <= now) hits.delete(key)
    }
    const key = `${keyPrefix}:${req.ip || req.socket?.remoteAddress || 'unknown'}`
    let entry = hits.get(key)
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs }
      hits.set(key, entry)
    }
    entry.count += 1
    res.setHeader('RateLimit-Limit', String(max))
    res.setHeader('RateLimit-Remaining', String(Math.max(0, max - entry.count)))
    res.setHeader('RateLimit-Reset', String(Math.ceil((entry.resetAt - now) / 1000)))
    if (entry.count > max) {
      res.setHeader('Retry-After', String(Math.ceil((entry.resetAt - now) / 1000)))
      return res.status(429).json({ message: 'Too many requests. Please wait and try again.' })
    }
    return next()
  }
}
