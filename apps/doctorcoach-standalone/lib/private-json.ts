/** Never leave account or workout responses in HTTP caches on shared devices. */
export function privateJson(data: unknown, init?: ResponseInit): Response {
  const headers = new Headers(init?.headers);
  headers.set('Cache-Control', 'private, no-store');
  return Response.json(data, { ...init, headers });
}

/** Bind each training read to its authenticated owner without changing its JSON shape. */
export function privateTrainingJson(owner:string,data:unknown,headers?:Record<string,string>):Response{
  return privateJson(data,{headers:{...headers,'X-DC-Training-Owner':encodeURIComponent(owner)}});
}
