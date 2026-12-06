export function isWebViewMessageFromPage(url: string, pagePrefix: string) {
  if (url.startsWith(pagePrefix)) return true;
  // Android 的消息可能包含来源站点，需要再次检查当前页面
  const origin = new URL(pagePrefix).origin;
  return url === origin || url === `${origin}/`;
}
