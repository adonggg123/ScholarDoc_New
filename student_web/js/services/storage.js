// ScholarDoc Student Web — Storage Service (Cloudinary)
// Mirrors storage_service.dart and cloudinary_service.dart

export const CLOUD_NAME = 'dc2wi71nx';
export const UPLOAD_PRESET = 'scholardoc_profiles';

export const StorageService = {
    CLOUD_NAME,
    UPLOAD_PRESET,

    /**
     * Upload a file or blob to Cloudinary with strict error & URL validation.
     * @param {File|Blob} file
     * @param {string} [folder='submissions']
     * @param {string} [resourceType='auto'] - 'auto' | 'image' | 'raw'
     * @returns {Promise<string>} secure_url
     */
    async uploadFile(file, folder = 'submissions', resourceType = 'auto') {
        const formData = new FormData();
        formData.append('file', file);
        formData.append('upload_preset', this.UPLOAD_PRESET);
        formData.append('folder', folder);

        const response = await fetch(
            `https://api.cloudinary.com/v1_1/${this.CLOUD_NAME}/${resourceType}/upload`,
            { method: 'POST', body: formData }
        );

        let result = null;
        try {
            result = await response.json();
        } catch (_) {}

        if (!response.ok) {
            throw new Error(result?.error?.message || `Upload failed (HTTP ${response.status})`);
        }

        if (!result?.secure_url) {
            throw new Error('Upload succeeded but Cloudinary returned no secure URL.');
        }
        return result.secure_url;
    },

    /**
     * Upload raw bytes (e.g., generated PDF or COR PDF) to Cloudinary.
     */
    async uploadBytes(bytes, fileName, folder = 'submissions', mimeType = 'application/pdf') {
        const blob = bytes instanceof Blob ? bytes : new Blob([bytes], { type: mimeType });
        const file = new File([blob], fileName, { type: mimeType });
        const resourceType = mimeType === 'application/pdf' ? 'raw' : 'auto';
        return this.uploadFile(file, folder, resourceType);
    },

    /**
     * Upload a data URL (e.g., cropped ID JPEG or signature PNG) to Cloudinary.
     */
    async uploadDataUrl(dataUrl, fileName, folder = 'submissions', resourceType = 'image') {
        const res = await fetch(dataUrl);
        const blob = await res.blob();
        const file = new File([blob], fileName, { type: blob.type || 'image/jpeg' });
        return this.uploadFile(file, folder, resourceType);
    },

    /**
     * Upload a student profile picture (validates image type and <= 8MB size).
     */
    async uploadProfilePicture(file) {
        if (!file) throw new Error('No image selected.');
        const validTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
        if (file.type && !validTypes.includes(file.type)) {
            throw new Error('Please upload a JPG, PNG, or WEBP image.');
        }
        if (file.size > 8 * 1024 * 1024) {
            throw new Error('Profile photo must be smaller than 8 MB.');
        }
        return this.uploadFile(file, 'profile_pictures', 'image');
    }
};

window.StorageService = StorageService;
export default StorageService;
