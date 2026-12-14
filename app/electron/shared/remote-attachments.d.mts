export function remoteImageTag(number: number): string;
export function replaceRemoteImageTags(message: string, replace: (tag: string, number: number) => string): string;
export function remoteAttachmentMessage(message: string, attachments: { type: string; imageNumber: number; path: string }[]): string;
export function shouldAttachPastedText(text: string, availableCharacters?: number): boolean;
