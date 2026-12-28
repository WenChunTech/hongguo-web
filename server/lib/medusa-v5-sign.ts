// SPDX-License-Identifier: GPL-3.0-only
// 播放接口 v5 便携签名器适配层。
//
// 移植自 sunnysky123/hongguo-web v1.5.1 的 core/medusa-v5.js（GPL-3.0-only）。
// 2026-12-24 起上游只接受当前官方客户端（7.4.5.32 一族）封装的 Medusa，
// 旧便携签名器（thl-sign）产出的 Medusa 在验签阶段被短路，一律返回
// HTTP 200 + 空正文，导致选集详情与播放同时失效。
// 新签名器只发 x-khronos / x-helios / x-medusa 三头（POST 时附 x-ss-stub），
// 内部按 query 的 SM3、body 的 MD5 与秒级时间戳选定服务端接受的分支并抖动 _rticket；
// query 必须包含完整的注册身份（device_id / iid / cdid）与设备环境字段。

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sm3 } from './sm3';

// vendor 签名器是 CommonJS，Bun 可直接 require。
const vendorPath = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'vendor', 'medusa-v5.cjs');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const MedusaV5: {
  sign(input: {
    base: string;
    values: Record<string, string>;
    body: Buffer | null;
    now?: number;
    field21?: number;
  }): { url: string; headers: Record<string, string> };
  setSm3(fn: (value: Buffer) => Buffer): void;
} = require(vendorPath);
// Bun 的 crypto 不暴露内置 sm3，注入项目已有的纯 JS 实现。
MedusaV5.setSm3(sm3);

/**
 * v5 播放签名：由 medusa-v5 选定分支并抖动 _rticket，返回最终 URL 与签名头。
 * 签名对 query 字节级敏感，调用方必须用返回的 url 原样发请求。
 *
 * @param base 不含 query 的 HTTPS 接口 URL
 * @param values 有序 query 参数（不含 _rticket，内部追加并抖动；需含完整身份与设备字段）
 * @param body 实际发送的请求体字节（GET 传 null）
 * @param now 毫秒时间戳
 */
export function signPlaybackV5(
  base: string,
  values: Record<string, string>,
  body: Buffer | null,
  now: number,
): { url: string; headers: Record<string, string> } {
  return MedusaV5.sign({ base, values, body, now });
}
