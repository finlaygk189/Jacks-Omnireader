import {networkInterfaces} from 'node:os';
import {isIP} from 'node:net';
export function localReaderHosts(){
 return ['localhost','127.0.0.1','[::1]',...Object.values(networkInterfaces()).flatMap(entries=>(entries||[]).filter(entry=>entry.family==='IPv4'&&isPrivateIPv4(entry.address)).map(entry=>entry.address))];
}
function isPrivateIPv4(address:string){
 if(isIP(address)!==4)return false;const [a,b]=address.split('.').map(Number);
 return a===10||a===192&&b===168||a===172&&b>=16&&b<=31||a===100&&b>=64&&b<=127;
}
/** Accept only the exact HTTP origin on this server's actual local interface and port. */
export function isLocalReaderOrigin(origin:string,host:string,port:number,hosts=localReaderHosts()){
 try{const url=new URL(origin);return url.origin===origin&&url.protocol==='http:'&&!url.username&&!url.password&&url.host===host&&Number(url.port||80)===port&&hosts.includes(url.hostname);}catch{return false;}
}
