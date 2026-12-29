// Request body parsing is for small application metadata only. Binary
// attachments upload directly to object storage and never pass through Express.
export const API_JSON_BODY_LIMIT = "1mb";
export const API_FORM_BODY_LIMIT = "16kb";
export const API_FORM_PARAMETER_LIMIT = 100;
