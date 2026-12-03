# Agent Flow webview

The unmodified browser renderer in `index.js` and `index.css` is from [agent-flow-app 0.9.6](https://www.npmjs.com/package/agent-flow-app/v/0.9.6), published from [patoles/agent-flow](https://github.com/patoles/agent-flow). Only `package/dist/webview/index.js` and `package/dist/webview/index.css` were extracted.

The downloaded npm tarball matched the registry's SHA-512 integrity value `sha512-CxOfdYsflOiUqgCuK1s5ZYaWqJzl+CCN/gM5gpyFfADxB0UMzq/sftGeIsVnxoOA93nH7oNacOkoGqJwWllSLw==`.

| File | SHA-256 |
| --- | --- |
| index.js | 47b9ccff480b566c07c3c397809da096eea42bbeb03a2f6f625ac52a4fdde061 |
| index.css | 0c9cd3e53923ce470272f577d87d406af19c5905c0857e5b2da21772cff15076 |
| LICENSE | 16535bc8f7cc0436effc91ce95981f139994fbe7031c0cdf54ab69fbf52f4440 |

The package declares Apache-2.0. The adjacent LICENSE is the [upstream license text](https://raw.githubusercontent.com/patoles/agent-flow/8c87489ad659082b93410eddfab7a5e95afb5cbf/LICENSE).

`index.html`, `frame.css` and `adapter.js` are the local frame integration. The frame receives its selection from its own parent and subscribes to one local job's event stream. Draft nodes describe the current form values.
