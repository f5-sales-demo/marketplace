import { createSmsv2ReleaseFetch } from '../../../platform/src/ce/release-publication';

/** Current pinned metadata only; downloaded assets remain anonymous. */
export const createGcpReleaseFetch = createSmsv2ReleaseFetch;
export const fetchGcpRelease: typeof fetch = (async (input, init) =>
  createSmsv2ReleaseFetch()(input, init)) as typeof fetch;
