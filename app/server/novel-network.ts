import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { EnvHttpProxyAgent, request } from 'undici';
import { Cookie, CookieAccessInfo, CookieJar } from 'cookiejar';
import { ProviderError } from './providers/http';
import { AsyncLocalStorage } from 'node:async_hooks';
/** The device identity used by LNReader's fetch helper, isolated per app request. */
export const novelRequestIdentity = new AsyncLocalStorage<string>();
export function publicIPv4(address: string) {
  if (isIP(address) !== 4) return false;
  const [a,b,c] = address.split('.').map(Number);
  return !(a===0 || a===10 || a===127 || a>=224 || (a===100 && b>=64 && b<=127) || (a===169 && b===254) || (a===172 && b>=16 && b<=31) || (a===192 && (b===168 || b===0 || b===2)) || (a===198 && (b===18 || b===19 || b===51)) || (a===203 && b===0 && c===113));
}
export function novelUrl(value: string) {
  let url: URL; try { url = new URL(value); } catch { throw new ProviderError('Invalid novel source URL.',400); }
  if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443') || isIP(url.hostname) || !url.hostname.includes('.') || /(?:^|\.)(?:localhost|local|internal|test|invalid)$/.test(url.hostname)) throw new ProviderError('Novel sources require a public HTTPS website.',400);
  return url;
}
/** Website cookies live only for one sandbox invocation, never in app sessions. */
export class NovelCookieJar {
  private jar = new CookieJar();
  header(url: URL) { return this.jar.getCookies(new CookieAccessInfo(url.hostname,url.pathname,true,false)).toValueString(); }
  remember(url: URL, values: string|string[]|undefined) {
    for (const raw of (Array.isArray(values)?values:values?[values]:[]).slice(0,32)) {
      if (raw.length > 4096 || this.jar.getCookies(CookieAccessInfo.All).length >= 128) continue;
      const cookie = new Cookie(raw,url.hostname,url.pathname.slice(0,url.pathname.lastIndexOf('/')) || '/');
      const domain = cookie.domain?.replace(/^\./,'').toLowerCase();
      if (!domain || (url.hostname!==domain && !url.hostname.endsWith(`.${domain}`))) continue;
      this.jar.setCookie(cookie,url.hostname,url.pathname);
    }
  }
}
/** Pin a validated public address, retain TLS/SNI/Host and honour the configured proxy.
 * Redirects are validated and pinned afresh. No app cookies/credentials are forwarded. */
export async function novelRequest(value: string, init: { method?: string; headers?: Record<string,string>; body?: string|Buffer } = {}, site?: string, media = false, signal?: AbortSignal, cookies?: NovelCookieJar) {
  let url = novelUrl(value);
  let method=init.method || 'GET'; let body=init.body;
  if(!['GET','POST','HEAD'].includes(method))throw new ProviderError('Unsupported source request method.',400);
  for (let hop=0;hop<4;hop++) {
    if (site) {
      const allowed = novelUrl(site).hostname.replace(/^www\./,'');
      // Blogger's retired country domain still appears in this plugin's project links.
      // Canonicalize this exact blog alias before applying the normal host restriction.
      if (allowed === 'skythewood.blogspot.com' && url.hostname === 'skythewood.blogspot.sg') url.hostname = allowed;
      if (!(allowed === 'novelarchive.cc' && url.hostname === 'novelarchive.st') && url.hostname.replace(/^www\./,'') !== allowed && !url.hostname.endsWith(`.${allowed}`)) throw new ProviderError('This plugin requested a website outside its source.');
    }
    const addresses = await lookup(url.hostname,{all:true,family:4});
    if (!addresses.length || addresses.some(item=>!publicIPv4(item.address))) throw new ProviderError('Private network addresses are not permitted.',400);
    const pinned = new URL(url); pinned.hostname=addresses[0].address;
    const dispatcher = new EnvHttpProxyAgent({ connect:{servername:url.hostname},requestTls:{servername:url.hostname} });
    const headers: Record<string,string> = { Host:url.host, 'User-Agent':'OmniReader/1.5 (personal novel reader)', Accept:media?'image/*':'text/html,application/json,text/plain' };
    const cookie = cookies?.header(url); if (cookie) headers.Cookie=cookie;
    for(const [key,val] of Object.entries(init.headers || {})) if (/^(accept|accept-language|content-type|referer|origin|x-requested-with|user-agent|rsc)$/i.test(key) && typeof val==='string' && val.length<2048 && !/[\r\n]/.test(val)) headers[key]=val;
    try {
      const response=await request(pinned,{dispatcher,method:method as 'GET'|'POST'|'HEAD',headers,body,signal:AbortSignal.any([AbortSignal.timeout(20000),...(signal?[signal]:[])])});
      // Discarding a redirect body emits an asynchronous abort error. Keep that
      // stream event handled; awaited reads still reject normally on failures.
      response.body.on('error',()=>{});
      cookies?.remember(url,response.headers['set-cookie']);
      if ([301,302,303,307,308].includes(response.statusCode)) {
        response.body.destroy();const raw=response.headers.location;const location=Array.isArray(raw)?raw[0]:raw;if(!location)throw new ProviderError('Invalid source redirect.');url=novelUrl(new URL(location,url).href);if(response.statusCode===303||([301,302].includes(response.statusCode)&&method==='POST')){method='GET';body=undefined;}continue;
      }
      const chunks:Uint8Array[]=[];let size=0;
      for await(const chunk of response.body){size+=chunk.length;if(size>8*1024*1024){response.body.destroy();throw new ProviderError('Novel response is too large.',413);}chunks.push(chunk);}
      const responseHeaders=Object.fromEntries(Object.entries(response.headers).filter(([,v])=>v!==undefined).map(([key,v])=>[key,Array.isArray(v)?v.join(', '):String(v)]));
      return {body:Buffer.concat(chunks),status:response.statusCode,url:url.href,headers:responseHeaders,ok:response.statusCode>=200&&response.statusCode<300};
    } finally {await dispatcher.close();}
  }
  throw new ProviderError('Too many novel source redirects.');
}
