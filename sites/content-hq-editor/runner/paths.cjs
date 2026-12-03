'use strict';

const path = require('node:path');
const root = path.resolve(__dirname, '../../..');
const cardRoot = path.join(root, 'instagram-card-news');
const session = new (require('node:async_hooks').AsyncLocalStorage)();

function activeSignal() {
  const signal = session.getStore()?.signal;
  signal?.throwIfAborted();
  return signal;
}

module.exports = {root, cardRoot, session, activeSignal};

