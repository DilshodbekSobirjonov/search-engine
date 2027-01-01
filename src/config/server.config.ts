export function getServerConfig(env = process.env) {
  const host = env.HOST?.trim() || '127.0.0.1';
  const port = Number(env.PORT || '3000');

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be an integer from 1 to 65535');
  }

  return { host, port };
}
