import type { UnifiedRequest, UnifiedResponse } from '../server/httpUtils';
import { handleAutofillPlace } from '../server/externalResolvers';

export default async function handler(req: UnifiedRequest, res: UnifiedResponse): Promise<void> {
  await handleAutofillPlace(req, res);
}
