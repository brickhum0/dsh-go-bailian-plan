# Third-party notices

## dsh-cost-meter

The Alibaba Cloud AccessKey flow used here (ACS3 request signing,
`GenerateCLIAccessToken`, and the personal Token Plan usage console endpoint)
was informed by and adapted from `dsh-cost-meter`.

- Source: <https://github.com/Han-1413141/dsh-cost-meter>
- License: MIT
- Copyright: Copyright (c) 2026 dsh-cost-meter contributors
- Reference files: `lib/aliyun-balance.js`, `lib/qwen-aliyun-ak.js`,
  `docs/qwen-cli-quota.md`

The MIT license text of that project:

```text
MIT License

Copyright (c) 2026 dsh-cost-meter contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## dsh-go

This package does not include dsh-go application source code. It targets the
dsh-go native plugin protocol and uses the host's plugin bridge at runtime.
Refer to <https://github.com/ccch1mneyyy/dsh-go> for the host license and
plugin API documentation.

## Node.js

The runtime uses Node.js built-in modules only. No third-party npm packages
are bundled in this repository.
