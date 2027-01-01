// Интернет для тестов: отвечает только на адреса из списка. pages — { адрес: разметка или { status, type, location, body } }
const http = require('node:http');
const https = require('node:https');
const { EventEmitter } = require('node:events');
const { Readable } = require('node:stream');

// Вернёт адреса, которые у него спросили, по порядку
function serve(t, pages) {
  const asked = [];
  const get = (url, options, done) => {
    asked.push(url.href);
    const call = new EventEmitter();
    const page = pages[url.href];
    setImmediate(() => {
      if (!page) return call.emit('error', new Error('нет такого сайта'));
      const { status = 200, type = 'text/html; charset=utf-8', location, body = '' } = typeof page === 'string' ? { body: page } : page;
      return done(Object.assign(Readable.from([Buffer.from(body)]), { statusCode: status, headers: { 'content-type': type, location } }));
    });
    return call;
  };
  for (const module of [http, https]) t.mock.method(module, 'get', get);
  return asked;
}

module.exports = { serve };
