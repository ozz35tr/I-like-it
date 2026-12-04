import type { UnifiedRequest, UnifiedResponse } from '../server/httpUtils';
import { handleBootstrap } from '../server/apiHandlers';

export default async function handler(req: UnifiedRequest, res: UnifiedResponse): Promise<void> {
  await handleBootstrap(req, res);
}
