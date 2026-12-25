// A runner may already be using the preferred port. Keep navigation and the
// request allowlist tied to the same loopback socket Vite actually acquired.
export function fixtureSocket(port) {
  return {host: '127.0.0.1', port, strictPort: false};
}

export async function listenFixture(server) {
  await server.listen();
  const address = server.httpServer?.address();
  if (!address || typeof address === 'string' || address.address !== '127.0.0.1' ||
      !Number.isInteger(address.port) || address.port < 1 || address.port > 65535) {
    throw new Error('Expected an IPv4 loopback fixture socket');
  }
  return 'http://127.0.0.1:' + address.port;
}
