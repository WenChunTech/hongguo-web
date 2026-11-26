// SPDX-License-Identifier: GPL-3.0-only
// 播放接口 v5 便携签名器适配层。
//
// 移植自 sunnysky123/hongguo-web v1.3.5 的 core/thl-sign.js + pure-sign.js
// signPlaybackV5（GPL-3.0-only），其签名算法上游为
// never88gone/THLRedGuo official-source → jackotom/hongguo-drama →
// N3urda/hongguoTV → woshishiq1/drpys。
//
// 为什么需要它：2026-11-25 起，手工移植的 v5 x-medusa 被上游判为无效
// （HTTP 200 + 0 字节空响应）；vendor 便携签名器产出的 medusa/helios
// 才能得到 code=0 与完整片源。播放请求只发 x-khronos/x-helios/x-medusa，
// x-gorgon/x-ladon/x-argus 上游不校验（参考实现实测结论）。

import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { sm3 } from './sm3';

// vendor 签名器是 CommonJS（打包的 IIFE），Bun 可直接 require。
const vendorPath = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'vendor', 'thl-sign.cjs');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const ThlSign: { sign(url: string, body: Buffer | null, epoch: number, device: { device_id: string; iid?: string }): Record<string, string> } =
  require(vendorPath);

const md5 = (value: Buffer) => crypto.createHash('md5').update(value).digest();
const le32 = (value: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(value >>> 0); return b; };

/** v5 query 编码：URLEncoder 兜底，额外转义 !'()（与参考实现字节级一致）。 */
function encodeV5Query(values: Record<string, string>): string {
  const encode = (value: string) => encodeURIComponent(String(value))
    .replace(/[!'()]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
  return Object.keys(values).map((k) => `${encode(k)}=${encode(String(values[k]))}`).join('&');
}

/** getIv：与当前 app-source.ts 同源的 32 位混淆（参考实现 branch 判定用）。 */
function getIv(iv: number, data: Buffer) {
  let value = iv >>> 0;
  for (let i = 0; i < data.length; i += 1) {
    if ((i & 1) === 0) value = ((value >>> 4) ^ value ^ (value << 6) ^ data[i]) >>> 0;
    else value = (~((value >>> 7) ^ value ^ (data[i] | (value << 12)))) >>> 0;
  }
  return value;
}

/** v5 分支：iv 低 4 位等于 12 才算 branch 0。 */
function branchV5(queryStr: string, body: Buffer | null, khronos: number) {
  const bodyMd5 = body && body.length ? md5(body) : Buffer.alloc(16);
  const q = sm3(Buffer.from(queryStr));
  const iv = getIv(getIv(getIv(0x20230928, q), bodyMd5), le32(khronos | 0));
  return (iv & 15) === 12 ? 0 : 1;
}

/**
 * v5 播放签名：在 0..1023 内调整 _rticket 直到 branch 0，
 * 再由便携签名器产出最终 URL 与三个签名头。
 *
 * @param base 不含 query 的接口 URL
 * @param values 有序 query 参数（不含 _rticket，本函数内部追加并抖动）
 * @param body 实际发送的字节（GET 传 null）
 * @param now 毫秒时间戳
 * @param device 注册身份（device_id 必须是 10-24 位数字）
 */
export function signPlaybackV5(
  base: string,
  values: Record<string, string>,
  body: Buffer | null,
  now: number,
  device: { device_id: string; iid?: string },
): { url: string; headers: Record<string, string> } {
  const ts = Math.floor(now / 1000);
  for (let offset = 0; offset <= 1023; offset += 1) {
    const ticket = now + offset;
    const query = encodeV5Query({ ...values, _rticket: String(ticket) });
    if (branchV5(query, body, ts) !== 0) continue;
    const url = `${base}?${query}`;
    const all = ThlSign.sign(url, body, ts, device);
    const headers: Record<string, string> = {
      'x-khronos': all['x-khronos'],
      'x-helios': all['x-helios'],
      'x-medusa': all['x-medusa'],
    };
    if (body && body.length > 0) {
      headers['Content-Type'] = 'application/json; charset=utf-8';
      headers['x-ss-stub'] = md5(body).toString('hex').toUpperCase();
    }
    return { url, headers };
  }
  throw new Error('无法生成播放签名');
}
