import dayjs from 'dayjs';
import {Buffer} from 'buffer';
import * as cheerio from 'cheerio/slim';
import * as htmlparser2 from 'htmlparser2';
import * as protobuf from 'protobufjs';
globalThis.__libraries={cheerio,htmlparser2,protobufjs:protobuf};

globalThis.Buffer=Buffer;globalThis.atob=value=>Buffer.from(value,'base64').toString('binary');globalThis.btoa=value=>Buffer.from(value,'binary').toString('base64');

globalThis.__libraries.dayjs=Object.assign(dayjs,{default:dayjs});
