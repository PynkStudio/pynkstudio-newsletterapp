import { type NewsletterContextSource } from "../server/context.js";
import { type NodeRequest, type NodeResponse } from "./http.js";
export type NodeHandler = (req: NodeRequest, res: NodeResponse) => Promise<void>;
/** Open pixel. Answers with the GIF whatever happens. */
export declare function createNodeOpenHandler(source: NewsletterContextSource): NodeHandler;
/** Click redirect. Fails closed to the site root on an unknown delivery. */
export declare function createNodeClickHandler(source: NewsletterContextSource): NodeHandler;
/**
 * RFC 8058 one-click unsubscribe.
 *
 * `POST` is the mailbox provider acting on its own — no human, no UI — so it
 * applies immediately. `GET` is a person who clicked the link their mail client
 * showed, and goes to the preference centre where they can keep some channels
 * and say why.
 */
export declare function createNodeUnsubscribeHandler(source: NewsletterContextSource): NodeHandler;
//# sourceMappingURL=handlers.d.ts.map