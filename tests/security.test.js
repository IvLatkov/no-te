import test from 'node:test'
import assert from 'node:assert/strict'
import { securityHeaders } from '../build/securityHeaders.js'
import { noteText } from '../src/data/notes.js'
import { isSupportedDocument, safeLink } from '../src/components/documentation/editorExtensions.js'

test('security policy blocks scripts/frames/objects and restricts backend connections to the configured origin', () => {
  const protectedHeaders = securityHeaders('https://approved.example', true)
  assert.ok(protectedHeaders.includes("script-src 'self' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com;"))
  assert.ok(protectedHeaders.includes("connect-src 'self' https://approved.example https://api.pwnedpasswords.com/range/;"))
  const headers = securityHeaders('https://approved.example')
  assert.match(headers, /script-src 'self';/)
  assert.doesNotMatch(headers, /script-src[^;\n]*unsafe|connect-src[^;\n]*\*/)
  assert.match(headers, /connect-src 'self' https:\/\/approved\.example https:\/\/api\.pwnedpasswords\.com\/range\/;/)
  assert.match(headers, /frame-ancestors 'none'/)
  assert.match(headers, /X-Frame-Options: DENY/)
  assert.match(headers, /object-src 'none'/)
  for (const url of ['https://user:pass@example.com', 'https://example.com/path', 'https://example.com/?x=1', 'http://remote.example', 'https://example.com/#fragment'])
    assert.throws(() => securityHeaders(url))
  assert.match(securityHeaders(), /connect-src 'self';/)
  const local = securityHeaders('http://127.0.0.1:54321')
  assert.match(local, /connect-src 'self' http:\/\/127\.0\.0\.1:54321 https:\/\/api\.pwnedpasswords\.com\/range\/;/)
  assert.doesNotMatch(local, /upgrade-insecure-requests/)
})

test('note indexing preserves ordinary text but safely bounds deep, cyclic and huge saved documents', () => {
  const text = text => ({ type: 'text', text })
  const p = value => ({ type: 'paragraph', content: [text(value)] })
  assert.equal(noteText({ type: 'doc', content: [p('First'), p('Second')] }), 'First\nSecond')
  let deep = text('too deep')
  for (let i = 0; i < 20000; i++) deep = { type: 'blockquote', content: [deep] }
  assert.doesNotThrow(() => noteText(deep))
  assert.equal(noteText(deep), '')
  const cycle = { type: 'blockquote', content: [] }; cycle.content.push(cycle)
  assert.doesNotThrow(() => noteText(cycle))
  assert.equal(noteText(text('x'.repeat(2000000))).length, 1000000)
  assert.ok(noteText({ type: 'doc', content: Array.from({ length: 110000 }, () => p('x')) }).length < 100001)
})

test('saved executable links and unsupported HTML nodes are rejected before editor rendering', () => {
  for (const href of ['javascript:alert(1)', 'data:text/html,<script>alert(1)</script>', 'vbscript:msgbox(1)', 'file:///etc/passwd']) {
    assert.equal(safeLink(href), null)
    assert.equal(isSupportedDocument({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'click', marks: [{ type: 'link', attrs: { href } }] }] }] }), false)
  }
  assert.equal(isSupportedDocument({ type: 'doc', content: [{ type: 'script', attrs: { src: 'https://attacker.example' } }] }), false)
  assert.equal(isSupportedDocument({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '<img src=x onerror=alert(1)>' }] }] }), true)
})
