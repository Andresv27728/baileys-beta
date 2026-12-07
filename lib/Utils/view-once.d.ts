import type { WAMessage, WAMessageContent, WAMessageKey } from '../Types/index.js';
import type { ILogger } from './logger.js';
import type { MediaDownloadOptions } from './messages-media.js';

export type ViewOnceMediaType = 'image' | 'video' | 'audio' | 'document' | 'sticker';

export interface ViewOnceContent {
  type: ViewOnceMediaType;
  typeKey: keyof WAMessageContent;
  media: any;
  content: WAMessageContent;
  viewOnce: boolean;
}

export interface DownloadViewOnceOptions {
  key?: WAMessageKey;
  downloadOptions?: MediaDownloadOptions;
  logger?: ILogger;
  reuploadRequest?: (message: WAMessage) => Promise<WAMessage>;
}

export interface DownloadedViewOnce extends ViewOnceContent {
  buffer: Buffer;
}

export interface ForwardViewOnceOptions extends DownloadViewOnceOptions {
  caption?: string;
  quoted?: WAMessage;
  sendOptions?: Record<string, any>;
}

export declare const isViewOnceMessage: (message: WAMessage | WAMessageContent | null | undefined) => boolean;

export declare const getViewOnceContent: (message: WAMessage | WAMessageContent | null | undefined) => ViewOnceContent | null;

export declare const downloadViewOnceMessage: (
  sock: { updateMediaMessage?: (message: WAMessage) => Promise<WAMessage> } | null | undefined,
  message: WAMessage | WAMessageContent,
  options?: DownloadViewOnceOptions
) => Promise<DownloadedViewOnce>;

export declare const forwardViewOnceMessage: (
  sock: {
    sendMessage: (jid: string, content: any, options?: any) => Promise<WAMessage>;
    updateMediaMessage?: (message: WAMessage) => Promise<WAMessage>;
  },
  message: WAMessage | WAMessageContent,
  jid: string,
  options?: ForwardViewOnceOptions
) => Promise<DownloadedViewOnce & { sent: WAMessage }>;
