import { atender } from './atender.mjs';

Deno.serve((req: Request) => atender(req, { env: Deno.env.toObject() }));
