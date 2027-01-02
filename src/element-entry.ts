/**
 * Auto-registering entry point for `<naija-ad>` (`naija-ads-web-sdk/element` and
 * `https://cdn.jsdelivr.net/npm/naija-ads-web-sdk@0.5/dist/element.js`).
 * Loading this module registers the `<naija-ad>` Custom Element automatically.
 */
import { createAds, defineNaijaAdElement, VERSION } from './index';

defineNaijaAdElement();

export { createAds, defineNaijaAdElement, VERSION };
