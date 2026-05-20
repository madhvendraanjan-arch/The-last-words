// Web Crypto API Engine for Client-Side Zero-Knowledge Encryption
const SecureVault = {
    key: null,

    // Derive a 256-bit AES-GCM key using PBKDF2
    async unlockVault(password) {
        const enc = new TextEncoder();
        const salt = "LegacyVault_Secure_Salt_2026"; // In a real app, salt is unique per user

        const keyMaterial = await crypto.subtle.importKey(
            "raw",
            enc.encode(password),
            { name: "PBKDF2" },
            false,
            ["deriveBits", "deriveKey"]
        );

        this.key = await crypto.subtle.deriveKey(
            {
                name: "PBKDF2",
                salt: enc.encode(salt),
                iterations: 100000,
                hash: "SHA-256"
            },
            keyMaterial,
            { name: "AES-GCM", length: 256 },
            true,
            ["encrypt", "decrypt"]
        );

        return true;
    },

    // Encrypt stringified data
    async encrypt(dataString) {
        if (!this.key) throw new Error("Vault is locked! Secret key not found.");

        const iv = crypto.getRandomValues(new Uint8Array(12));
        const enc = new TextEncoder();
        const encodedData = enc.encode(dataString);

        const ciphertextBuffer = await crypto.subtle.encrypt(
            { name: "AES-GCM", iv: iv },
            this.key,
            encodedData
        );

        // Convert buffers to base64 for storage without hitting max call stack
        const ivBase64 = btoa(String.fromCharCode.apply(null, iv));

        const cipherBytes = new Uint8Array(ciphertextBuffer);
        let cipherBinary = '';
        const chunkSize = 16384; // Safe chunk size to avoid stack overflow
        for (let i = 0; i < cipherBytes.length; i += chunkSize) {
            cipherBinary += String.fromCharCode.apply(null, cipherBytes.subarray(i, i + chunkSize));
        }
        const cipherBase64 = btoa(cipherBinary);

        return JSON.stringify({ iv: ivBase64, data: cipherBase64 });
    },

    // Decrypt data
    async decrypt(encryptedJsonPayload) {
        if (!this.key) throw new Error("Vault is locked! Secret key not found.");

        const parsed = JSON.parse(encryptedJsonPayload);

        const ivStr = atob(parsed.iv);
        const iv = new Uint8Array(ivStr.length);
        for (let i = 0; i < ivStr.length; i++) {
            iv[i] = ivStr.charCodeAt(i);
        }

        const cipherStr = atob(parsed.data);
        const ciphertext = new Uint8Array(cipherStr.length);
        for (let i = 0; i < cipherStr.length; i++) {
            ciphertext[i] = cipherStr.charCodeAt(i);
        }

        try {
            const decryptedBuffer = await crypto.subtle.decrypt(
                { name: "AES-GCM", iv: iv },
                this.key,
                ciphertext
            );
            const dec = new TextDecoder();
            return dec.decode(decryptedBuffer);
        } catch (e) {
            console.error("Decryption failed. Incorrect master password?");
            throw e;
        }
    }
};

window.SecureVault = SecureVault;
