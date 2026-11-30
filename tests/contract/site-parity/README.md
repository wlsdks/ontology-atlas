# tests/contract/site-parity

Guards what the website's prerender stands on. `head-hoisting` renders the real document and reads where
React put each tag; `build-time-readers` keeps the browser bundle from importing the readers that need
Node.
