const { test } = require('node:test')
const assert = require('node:assert/strict')
test(
  'native callback crosses Swift and Node-API without enabling capture',
  { skip: process.platform !== 'darwin', timeout: 5000 },
  async () => {
    const native = require('../electron/native/trace-capture.node')
    try {
      const message = await new Promise((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error('Native callback did not arrive')),
          2000,
        )
        native.start(false, false, (line) => {
          clearTimeout(timer)
          try {
            resolve(JSON.parse(line))
          } catch (error) {
            reject(error)
          }
        })
      })
      assert.equal(message.type, 'captureStatus')
      assert.equal(message.inProcess, true)
      assert.equal(typeof message.accessibility, 'boolean')
    } finally {
      native.stop()
    }
  },
)
