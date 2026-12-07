import { Boom } from '@hapi/boom';
import {
    downloadMediaMessage,
    normalizeMessageContent
} from './messages.js';
import { downloadContentFromMessage } from './messages-media.js';

const MEDIA_TYPES = {
    imageMessage: 'image',
    videoMessage: 'video',
    audioMessage: 'audio',
    documentMessage: 'document',
    stickerMessage: 'sticker'
};

const noopLogger = {
    level: 'silent',
    child: () => noopLogger,
    trace: () => {},
    debug: () => {},
    info: () => {},
    warn: () => {},
    error: () => {},
    fatal: () => {}
};

const getMediaType = content => {
    if (!content) return null;
    const typeKey = Object.keys(content).find(key => MEDIA_TYPES[key]);
    return typeKey ? { typeKey, type: MEDIA_TYPES[typeKey] } : null;
};

/**
 * Returns true when the message is wrapped as a view once message.
 */
export const isViewOnceMessage = message => {
    const content = message?.message || message;
    return Boolean(
        content?.viewOnceMessage ||
        content?.viewOnceMessageV2 ||
        content?.viewOnceMessageV2Extension
    );
};

/**
 * Extracts the inner media from a view once (or any wrapped) message.
 * Returns null when the message does not contain supported media.
 */
export const getViewOnceContent = message => {
    const original = message?.message || message;
    if (!original) return null;

    const content = normalizeMessageContent(original);
    const mediaType = getMediaType(content);
    if (!mediaType) return null;

    return {
        ...mediaType,
        media: content[mediaType.typeKey],
        content,
        viewOnce: isViewOnceMessage(original)
    };
};

/**
 * Downloads the media of a view once message as a Buffer.
 *
 * @param {object} sock WhatsApp socket (optional, used for media reupload)
 * @param {object} message WAMessage or raw message content
 * @param {object} [options]
 * @param {object} [options.key] WAMessageKey when message is raw content
 * @param {object} [options.downloadOptions] Options passed to the downloader
 * @param {object} [options.logger] Logger used by the downloader
 * @param {Function} [options.reuploadRequest] Custom reupload handler
 */
export const downloadViewOnceMessage = async (sock, message, options = {}) => {
    const content = message?.message || message;
    const extracted = getViewOnceContent(content);

    if (!extracted) {
        throw new Boom('No supported view once media found', {
            statusCode: 400,
            data: message
        });
    }

    const key = message?.key || options.key;
    const downloadOptions = options.downloadOptions || {};
    const ctx = {
        logger: options.logger || noopLogger,
        reuploadRequest: options.reuploadRequest ||
            (typeof sock?.updateMediaMessage === 'function'
                ? msg => sock.updateMediaMessage(msg)
                : undefined)
    };

    let buffer;

    try {
        buffer = await downloadMediaMessage(
            { key, message: content },
            'buffer',
            downloadOptions,
            ctx
        );
    } catch (error) {
        if (!extracted.media?.mediaKey) throw error;

        const stream = await downloadContentFromMessage(
            extracted.media,
            extracted.type,
            downloadOptions
        );
        const chunks = [];
        for await (const chunk of stream) chunks.push(chunk);
        buffer = Buffer.concat(chunks);
    }

    if (!Buffer.isBuffer(buffer) || !buffer.length) {
        throw new Boom('Downloaded view once media is empty', {
            statusCode: 400,
            data: message
        });
    }

    return { ...extracted, buffer };
};

const buildMediaPayload = ({ type, media, buffer, caption }) => {
    const mimetype = media?.mimetype || '';

    switch (type) {
        case 'image':
            return {
                image: buffer,
                caption,
                mimetype: mimetype || 'image/jpeg'
            };
        case 'video':
            return {
                video: buffer,
                caption,
                mimetype: mimetype || 'video/mp4'
            };
        case 'audio':
            return {
                audio: buffer,
                mimetype: mimetype || 'audio/ogg; codecs=opus',
                ptt: Boolean(media?.ptt)
            };
        case 'document':
            return {
                document: buffer,
                caption,
                mimetype: mimetype || 'application/octet-stream',
                fileName: media?.fileName || 'view-once'
            };
        case 'sticker':
            return {
                sticker: buffer
            };
        default:
            throw new Boom(`Unsupported media type: ${type}`, { statusCode: 400 });
    }
};

/**
 * Downloads a view once message and forwards it to a chat.
 *
 * @param {object} sock WhatsApp socket
 * @param {object} message WAMessage or raw message content
 * @param {string} jid Destination chat
 * @param {object} [options]
 * @param {string} [options.caption] Caption for image/video/document
 * @param {object} [options.quoted] Message to quote
 * @param {object} [options.sendOptions] Extra options for sendMessage
 * @returns {Promise<object>} Downloaded media plus the sent message
 */
export const forwardViewOnceMessage = async (sock, message, jid, options = {}) => {
    const downloaded = await downloadViewOnceMessage(sock, message, options);
    const caption = options.caption ?? downloaded.media?.caption ?? '';
    const payload = buildMediaPayload({ ...downloaded, caption });
    const sendOptions = options.quoted
        ? { quoted: options.quoted, ...(options.sendOptions || {}) }
        : options.sendOptions;

    const sent = await sock.sendMessage(jid, payload, sendOptions);

    if (downloaded.type === 'audio' && caption) {
        await sock.sendMessage(jid, { text: caption }, sendOptions);
    }

    return { ...downloaded, sent };
};
