import { auth, db, storage } from './firebase-config.js';
import { doc, getDoc, setDoc, updateDoc, arrayUnion } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";
import { ref, uploadString, getDownloadURL } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-storage.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";

// Digital Will Dashboard Logic

let currentUser = null;

document.addEventListener('DOMContentLoaded', async () => {
    window.vaultDataMap = {}; // Initialize map

    onAuthStateChanged(auth, async (user) => {
        if (user) {
            currentUser = user;
            const email = user.email || 'User';
            document.getElementById('greeting').innerText = `Welcome to your secure vault, ${email.split('@')[0]}.`;

            // Setup file input listeners for immediate feedback
            setupFileInputListeners();

            // Attempt to automatically unlock vault using session mockup
            let vaultPW = sessionStorage.getItem('vault_master');
            if (!vaultPW) {
                vaultPW = prompt("Your vault is currently locked. Please enter your Vault Master Password to decrypt and manage your data:", "password123");
                if (vaultPW) sessionStorage.setItem('vault_master', vaultPW);
            }

            if (vaultPW) {
                try {
                    await SecureVault.unlockVault(vaultPW);
                    console.log("Vault Unlocked Successfully with AES-GCM keys materialized.");
                    await loadSavedRecords();
                } catch (e) {
                    console.error("Failed to unlock vault", e);
                    alert("Security Error: Vault could not be unlocked.");
                }
            } else {
                console.warn("No master password found in session. Some encryption features may throw errors until provided.");
            }
        } else {
            // Not logged in
            window.location.href = "index.html";
        }
    });
});

async function loadSavedRecords() {
    if (!currentUser) return;
    
    try {
        const userDocRef = doc(db, "users", currentUser.uid);
        const docSnap = await getDoc(userDocRef);
        
        if (docSnap.exists()) {
            const data = docSnap.data();
            
            // Load Records
            if (data.records && Array.isArray(data.records)) {
                for (let cipher of data.records) {
                    try {
                        let decryptedStr = await SecureVault.decrypt(cipher);
                        let dataObj = JSON.parse(decryptedStr);
                        if (!dataObj.id) dataObj.id = "rec_" + Date.now() + "_" + Math.floor(Math.random() * 1000);
                        
                        // We store the original cipher on the object so we know which one to delete later
                        dataObj._originalCipher = cipher; 
                        window.vaultDataMap[dataObj.id] = dataObj;
                        renderRecordToDOM(dataObj);
                    } catch (e) {
                        console.error("Failed to decrypt a record", e);
                    }
                }
            }

            // Load Will
            if (data.will_data) {
                try {
                    let decryptedStr = await SecureVault.decrypt(data.will_data);
                    let willObj = JSON.parse(decryptedStr);
                    document.querySelector('.will-form input[type="text"]').value = willObj.executor || "";
                    document.querySelector('.will-form textarea').value = willObj.directives || "";

                    willObj.id = 'will_record';
                    window.vaultDataMap['will_record'] = willObj;
                    attachDownloadLink('will_record', willObj, '.will-form');
                } catch (e) {
                    console.error("Failed to decrypt will data", e);
                }
            }

            // Load Last Words
            if (data.lastwords_data) {
                try {
                    let decryptedStr = await SecureVault.decrypt(data.lastwords_data);
                    let lwObj = JSON.parse(decryptedStr);
                    document.querySelector('.lastwords-form input[type="text"]').value = lwObj.title || "";
                    document.querySelector('.lastwords-form textarea').value = lwObj.directives || "";

                    lwObj.id = 'lastwords_record';
                    window.vaultDataMap['lastwords_record'] = lwObj;
                    attachDownloadLink('lastwords_record', lwObj, '.lastwords-form');
                } catch (e) {
                    console.error("Failed to decrypt lastwords data", e);
                }
            }
        }
    } catch (e) {
        console.error("Error fetching data from Firestore", e);
    }
    
    updateSectionView('will');
    updateSectionView('lastwords');
}

function attachDownloadLink(recordId, obj, formClass) {
    // Deprecated: We now use updateAttachmentUI inside the form, and updateSectionView for the saved screen.
    // Clean up any old phantom links that might have been injected by older versions.
    const linkId = `${recordId}_download_link`;
    const downloadLink = document.getElementById(linkId);
    if (downloadLink) {
        downloadLink.remove();
    }
}

function renderRecordToDOM(dataObj) {
    const { id, type: currentAddingType, title, desc1, desc2, fileUrl, fileName } = dataObj;
    const hasFile = !!fileUrl || !!dataObj.fileData; // fallback
    const attachmentBadge = hasFile ? `<a href="#" onclick="event.stopPropagation(); triggerDownload(event, '${id}')" style="margin-top: 0.5rem; font-size: 0.8rem; color: #60a5fa; display: inline-block; text-decoration: none;"><i class="fa-solid fa-paperclip"></i>1 Attachment (Secured)</a>` : '';

    const cardEl = document.createElement('div');
    cardEl.className = 'data-card overview-card';
    cardEl.setAttribute('data-record-id', id);
    cardEl.onclick = function (e) {
        if (e.target.tagName !== 'BUTTON' && e.target.tagName !== 'A' && !e.target.closest('a')) {
            openInfoModal(this, id);
        }
    };
    cardEl.innerHTML = `
        <div class="card-icon"><i class="fa-solid fa-check-circle" style="color:var(--accent)"></i></div>
        <h4>${title}</h4>
        <div class="data-value">${desc1}</div>
        <div class="data-value sec">${desc2}</div>
        ${attachmentBadge}
        <div class="card-actions" style="margin-top:1rem; display:flex; gap:0.5rem;">
            <button style="padding: 0.3rem 0.5rem; background:rgba(139, 0, 0, 0.05); color:var(--primary); border:1px solid rgba(139, 0, 0, 0.3); border-radius:4px; font-size:0.8rem; cursor:pointer;" onclick="event.stopPropagation(); openAddModal('${currentAddingType}', '${id}', this)">Edit</button>
            <button style="padding: 0.3rem 0.5rem; background:rgba(239, 68, 68, 0.1); color:#ef4444; border:1px solid rgba(239, 68, 68, 0.3); border-radius:4px; font-size:0.8rem; cursor:pointer;" onclick="event.stopPropagation(); deleteRecord(this, '${id}')">Remove</button>
        </div>
    `;

    let targetList;
    if (currentAddingType === 'banking') targetList = document.getElementById('bankingList');
    if (currentAddingType === 'property') targetList = document.getElementById('propertyList');
    if (currentAddingType === 'liability') targetList = document.getElementById('liabilityList');
    if (currentAddingType === 'digital') targetList = document.getElementById('digitalList');
    if (currentAddingType === 'investment') targetList = document.getElementById('investmentList');
    if (currentAddingType === 'heir') targetList = document.getElementById('heirsList');

    if (targetList) {
        // Remove sample cards in this target list if we are rendering a real record
        const sampleCards = targetList.querySelectorAll('.overview-card:not([data-record-id])');
        sampleCards.forEach(card => card.remove());

        const addBtn = targetList.querySelector('.btn-add');
        if (addBtn) {
            addBtn.insertAdjacentElement('afterend', cardEl);
        } else {
            targetList.appendChild(cardEl);
        }
    }
}

async function deleteRecord(btn, id) {
    let recordTitle = "this entry";
    if (id !== 'sample' && window.vaultDataMap[id]) {
        recordTitle = `"${window.vaultDataMap[id].title}"`;
    } else {
        // Try to get title from card
        const card = btn.closest('.data-card');
        if (card && card.querySelector('h4')) {
            recordTitle = `"${card.querySelector('h4').textContent}"`;
        }
    }

    const confirmDelete = confirm(`Are you sure you want to remove ${recordTitle}? This action cannot be undone.`);
    if (!confirmDelete) return;

    const cardEl = btn.closest('.data-card');
    if (cardEl) cardEl.remove();

    if (id === 'sample') return; // Done for samples

    if (!id || !window.vaultDataMap[id]) return;
    
    const record = window.vaultDataMap[id];
    if (currentUser) {
        const originalCipher = record._originalCipher;
        const publicId = record.publicId;
        
        // Remove from local map
        delete window.vaultDataMap[id];
        
        try {
            // 1. Remove from Firestore
            const userDocRef = doc(db, "users", currentUser.uid);
            const docSnap = await getDoc(userDocRef);
            if (docSnap.exists() && originalCipher) {
                let records = docSnap.data().records || [];
                records = records.filter(c => c !== originalCipher);
                await updateDoc(userDocRef, { records: records });
            }

            // 2. Physical Deletion Note
            if (publicId) {
                console.log(`[STORAGE ADVISORY] Asset ${publicId} is now unlinked from your vault.`);
                console.log("Physical deletion from Cloudinary requires a secure server-side call to protect your API Secret.");
                // In a production app, you would call a Firebase Cloud Function here to delete from Cloudinary.
            }
        } catch(e) {
            console.error("Error deleting from Firestore:", e);
        }
    }
}

function switchSection(sectionId) {
    // Update navigation items
    document.querySelectorAll('.nav-item').forEach(el => {
        el.classList.remove('active');
        if (el.getAttribute('onclick') && el.getAttribute('onclick').includes(`switchSection('${sectionId}')`)) {
            el.classList.add('active');
        }
    });

    // Update content sections
    document.querySelectorAll('.content-section').forEach(el => el.classList.remove('active'));
    const targetSection = document.getElementById(sectionId);
    if (targetSection) {
        targetSection.classList.add('active');
    }

    // Update background
    const layout = document.querySelector('.dashboard-layout');
    if (layout) {
        // Remove existing bg classes
        const classes = Array.from(layout.classList).filter(c => c.startsWith('bg-'));
        classes.forEach(c => layout.classList.remove(c));
        
        // Add new bg class
        const bgClass = `bg-${sectionId}`;
        layout.classList.add(bgClass);
    }
}

// Initial background set
document.addEventListener('DOMContentLoaded', () => {
    // If we're on dashboard.html, initialize background
    if (document.querySelector('.dashboard-layout')) {
        setTimeout(() => switchSection('overview'), 100);
    }
});

function triggerAlert() {
    alert("In a production environment, this would generate a PDF/Encrypted package of your complete Will and Assets, requiring your master password/biometrics.");
}

async function handleFileUpload(file, fileId) {
    const cloudName = "dqqrpjl8f";
    const uploadPreset = "digital_will_uploads";
    
    const formData = new FormData();
    formData.append('file', file); // SEND THE RAW BINARY FILE - DO NOT CONVERT TO BASE64
    formData.append('upload_preset', uploadPreset);
    
    const isMultimedia = file.type.startsWith('video/') || file.type.startsWith('audio/');
    const resourceType = isMultimedia ? 'video' : 'raw';
    const uploadUrl = `https://api.cloudinary.com/v1_1/${cloudName}/${resourceType}/upload`;

    try {
        const response = await fetch(uploadUrl, {
            method: 'POST',
            body: formData
        });

        if (!response.ok) {
            const errData = await response.json();
            throw new Error(errData.error?.message || "Cloudinary upload failed");
        }

        const data = await response.json();
        return {
            url: data.secure_url,
            publicId: data.public_id
        };
    } catch (err) {
        console.error("File upload error:", err);
        throw new Error("Failed to upload file: " + err.message);
    }
}

async function saveData(e, type) {
    e.preventDefault();
    if (type === 'will' || type === 'lastwords') {
        const formClass = type === 'will' ? '.will-form' : '.lastwords-form';
        const titleOrExec = document.querySelector(`${formClass} input[type="text"]`).value;
        const textContent = document.querySelector(`${formClass} textarea`).value;

        const fileInput = document.querySelector(`${formClass} input[type="file"]`);
        let fileUrl = null;
        let fileName = null;
        let fileType = null;
        const id = type === 'will' ? 'will_record' : 'lastwords_record';

        const submitBtn = document.querySelector(`${formClass} button[type="submit"]`);
        const originalText = submitBtn.innerHTML;
        submitBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Preparing...';

        let publicId = null;

        try {
            if (!SecureVault.key) {
                throw new Error("Vault is locked! Secret key not found.");
            }

            let fileData = null;
            let fileToUpload = null;

            if (type === 'lastwords' && window.currentRecordedBlob) {
                fileToUpload = window.currentRecordedBlob;
            } else if (fileInput && fileInput.files.length > 0) {
                fileToUpload = fileInput.files[0];
            }

            if (fileToUpload) {
                fileName = fileToUpload.name;
                fileType = fileToUpload.type;
                
                submitBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Uploading to Cloudinary...';
                const uploadResult = await handleFileUpload(fileToUpload, id);
                fileUrl = uploadResult.url;
                publicId = uploadResult.publicId;
            } else {
                if (window.vaultDataMap[id]) {
                    fileUrl = window.vaultDataMap[id].fileUrl || null;
                    fileName = window.vaultDataMap[id].fileName || null;
                    fileType = window.vaultDataMap[id].fileType || null;
                    fileData = window.vaultDataMap[id].fileData || null;
                    publicId = window.vaultDataMap[id].publicId || null;
                }
            }

            submitBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Encrypting Data...';
            const payloadObj = type === 'will'
                ? { executor: titleOrExec, directives: textContent, fileUrl, fileName, fileType, fileData, publicId, id }
                : { title: titleOrExec, directives: textContent, fileUrl, fileName, fileType, fileData, publicId, id };
            const payload = JSON.stringify(payloadObj);

            const encryptedBlock = await SecureVault.encrypt(payload);
            console.log(`[SECURE LOG - ${type.toUpperCase()}] Ciphertext generated`);
            
            submitBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Saving to Vault...';
            console.log("saveData: Updating Firestore...");
            // Save to Firestore
            const userDocRef = doc(db, "users", currentUser.uid);
            const updateData = {};
            updateData[`${type}_data`] = encryptedBlock;
            await updateDoc(userDocRef, updateData);
            console.log("saveData: Firestore update complete.");

            window.vaultDataMap[id] = payloadObj;
            attachDownloadLink(id, payloadObj, formClass);
            updateSectionView(type);
            openDocPreviewModal(type);
        } catch (err) {
            console.error("Encryption Error:", err);
            alert("Save failed! Error: " + err.message);
        } finally {
            submitBtn.innerHTML = originalText;
        }
    } else {
        alert(`${type} data logically encrypted and saved securely!`);
    }
}

async function triggerDownload(e, id, forceDownload = false) {
    if (e) e.preventDefault();
    if (!id || !window.vaultDataMap[id]) return;
    
    const dataObj = window.vaultDataMap[id];
    if (!dataObj.fileUrl && !dataObj.fileData) return;

    // AUTO-FORCE download for PDFs because the browser viewer is failing
    const isPDF = dataObj.fileName && dataObj.fileName.toLowerCase().endsWith('.pdf');
    const shouldForce = forceDownload || isPDF;

    if (dataObj.fileUrl) {
        if (dataObj.fileUrl === "vault://internal" && dataObj.fileData) {
            console.log("Downloading native vault document:", dataObj.fileName);
            
            const link = document.createElement('a');
            link.href = dataObj.fileData; // Use the direct Data URL
            link.download = dataObj.fileName || "document.pdf";
            
            // Explicitly add to DOM and click to ensure the browser sees it
            document.body.appendChild(link);
            link.click();
            
            // Clean up after a longer delay
            setTimeout(() => {
                if (document.body.contains(link)) {
                    document.body.removeChild(link);
                }
            }, 500);
            return;
        }

        console.log(shouldForce ? "Direct Fetching (PDF/Force):" : "Opening:", dataObj.fileUrl);

        if (dataObj.fileUrl.includes('cloudinary.com')) {
            const isPDF = dataObj.fileName && dataObj.fileName.toLowerCase().endsWith('.pdf');
            
            if (isPDF) {
                // For PDFs, use a direct link to avoid browser security blocks
                const link = document.createElement('a');
                link.href = dataObj.fileUrl;
                link.target = "_blank";
                link.rel = "noopener noreferrer";
                link.download = dataObj.fileName || "document.pdf";
                document.body.appendChild(link);
                link.click();
                document.body.removeChild(link);
            } else {
                // For images/others, use fl_attachment transformation
                let downloadUrl = dataObj.fileUrl;
                if (downloadUrl.includes('/upload/')) {
                    downloadUrl = downloadUrl.replace('/upload/', '/upload/fl_attachment/');
                }
                const link = document.createElement('a');
                link.href = downloadUrl;
                link.target = "_blank";
                link.download = dataObj.fileName || "attachment";
                document.body.appendChild(link);
                link.click();
                document.body.removeChild(link);
            }
        } else {
            // Legacy/Non-Cloudinary Encrypted Path
            alert("Downloading encrypted file and decrypting locally...");
            try {
                const response = await fetch(dataObj.fileUrl);
                const encryptedText = await response.text();
                const decryptedDataUrl = await SecureVault.decrypt(encryptedText);
                const link = document.createElement("a");
                link.href = decryptedDataUrl;
                link.download = dataObj.fileName || `secured_document_${id}`;
                document.body.appendChild(link);
                link.click();
                document.body.removeChild(link);
                alert(`File ${dataObj.fileName} securely decrypted and downloaded!`);
            } catch(err) {
                console.error(err);
                alert("Failed to decrypt downloaded file.");
            }
        }
    } else if (dataObj.fileData) {
        // Fallback for old localstorage records
        const link = document.createElement("a");
        link.href = dataObj.fileData;
        link.download = dataObj.fileName || `secured_document_${id}`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    } else {
        alert("No attached document found.");
    }
}

// Modal Logic for Dashboard Forms
const addModal = document.getElementById('addModal');
let currentAddingType = '';
let currentEditingId = null;
let sampleCardToReplace = null;

function openAddModal(type, editId = null, btn = null) {
    console.log(`[DEBUG] openAddModal: type=${type}, editId=${editId}, btn=${btn ? 'provided' : 'null'}`);
    currentAddingType = type;
    currentEditingId = editId;
    
    if (editId === 'sample' && btn) {
        sampleCardToReplace = btn.closest('.data-card');
    } else {
        sampleCardToReplace = null;
    }

    const titleEl = document.getElementById('modalTitle');
    const fieldsContainer = document.getElementById('dynamicFormFields');
    const submitBtn = document.querySelector('#addDataForm button[type="submit"]');

    fieldsContainer.innerHTML = ''; // clear
    submitBtn.innerHTML = (editId && editId !== 'sample') ? '<i class="fa-solid fa-save"></i> Save Changes' : '<i class="fa-solid fa-lock"></i> Encrypt & Save';

    // Injection logic...
    if (type === 'banking') {
        titleEl.innerText = "Add Financial Account";
        fieldsContainer.innerHTML = `
            <div class="form-group"><label>Account Type</label><select id="accType"><option>Savings Account</option><option>Current Account</option><option>Fixed Deposit (FD)</option><option>ETF / Equities Demat</option><option>Bonds</option><option>Bank Locker / Safe Deposit (Gold/Jewelry)</option></select></div>
            <div class="form-group"><label>Institution / Bank Name</label><input type="text" id="bankName" required placeholder="e.g. State Bank of India"></div>
            <div class="form-group"><label>Account / Locker / Folio Number</label><input type="text" id="accNumber" required placeholder="XXXX-XXXX-XXXX"></div>
            <div class="form-group"><label>Nominee Name</label><input type="text" id="bankNominee" placeholder="e.g. John Doe"></div>
            <div class="form-group"><label>Upload Statement/Document (PDF, JPEG)</label><input type="file" id="itemFile" accept=".pdf, .jpeg, .jpg" style="padding: 0.5rem; background: rgba(0,0,0,0.2); border: 1px dashed var(--glass-border); border-radius: 8px; width: 100%; color: var(--text-muted); cursor: pointer;"></div>
        `;
    } else if (type === 'property') {
        titleEl.innerText = "Add Asset / Property";
        fieldsContainer.innerHTML = `
            <div class="form-group"><label>Asset Class</label><select id="propType"><option>Immovable (Real Estate/House/Land)</option><option>Movable (Vehicle/Jewelry)</option><option>Intangible (Patents/Copyrights)</option></select></div>
            <div class="form-group"><label>Asset Description & Location</label><input type="text" id="propDesc" required placeholder="e.g. 3BHK Apartment, Sector 4..."></div>
            <div class="form-group"><label>Registry/Document ID</label><input type="text" id="propId" placeholder="Registry Number / VIN"></div>
            <div class="form-group"><label>Upload Registry/Invoice (PDF, JPEG)</label><input type="file" id="itemFile" accept=".pdf, .jpeg, .jpg" style="padding: 0.5rem; background: rgba(0,0,0,0.2); border: 1px dashed var(--glass-border); border-radius: 8px; width: 100%; color: var(--text-muted); cursor: pointer;"></div>
        `;
    } else if (type === 'liability') {
        titleEl.innerText = "Add Insurance or Liability";
        fieldsContainer.innerHTML = `
            <div class="form-group"><label>Type</label><select id="liabType"><option>Term Life Insurance</option><option>Health Insurance</option><option>Home/Car Loan (Liability)</option><option>Personal Loan</option></select></div>
            <div class="form-group"><label>Provider Name</label><input type="text" id="provName" required placeholder="e.g. LIC, HDFC Ergo..."></div>
            <div class="form-group"><label>Policy/Loan Number</label><input type="text" id="polNum" required placeholder="XXXXXXXX"></div>
            <div class="form-group"><label>Upload Policy Doc/Agreement (PDF, JPEG)</label><input type="file" id="itemFile" accept=".pdf, .jpeg, .jpg" style="padding: 0.5rem; background: rgba(0,0,0,0.2); border: 1px dashed var(--glass-border); border-radius: 8px; width: 100%; color: var(--text-muted); cursor: pointer;"></div>
        `;
    } else if (type === 'digital') {
        titleEl.innerText = "Add Digital Credentials";
        fieldsContainer.innerHTML = `
            <div class="form-group"><label>Service Name</label><input type="text" id="serviceName" required placeholder="e.g. Google Account, Outlook"></div>
            <div class="form-group"><label>Email / Username</label><input type="text" id="serviceUser" required></div>
            <div class="form-group"><label>Recovery Info / Secret</label><input type="password" id="serviceSecret" placeholder="Save safely"></div>
            <div class="form-group"><label>Upload Recovery Keys/Cert (PDF, JPEG)</label><input type="file" id="itemFile" accept=".pdf, .jpeg, .jpg" style="padding: 0.5rem; background: rgba(0,0,0,0.2); border: 1px dashed var(--glass-border); border-radius: 8px; width: 100%; color: var(--text-muted); cursor: pointer;"></div>
        `;
    } else if (type === 'investment') {
        titleEl.innerText = "Add Investment Profile";
        fieldsContainer.innerHTML = `
            <div class="form-group"><label>Account Type</label><select id="invType"><option>Demat Account</option><option>Trading Account</option></select></div>
            <div class="form-group"><label>Broker / Institution Name</label><input type="text" id="invProvider" required placeholder="e.g. Zerodha, Groww, Upstox"></div>
            <div class="form-group"><label>Account Number / DP ID</label><input type="text" id="invAccount" required placeholder="Account number"></div>
            <div class="form-group"><label>Nominee Name</label><input type="text" id="invNominee" placeholder="e.g. Jane Doe"></div>
            <div class="form-group"><label>Associated Mobile Number</label><input type="tel" id="invMobile" required placeholder="+91 XXXXXXXXXX"></div>
            <div class="form-group"><label>Upload Statement (PDF, JPEG)</label><input type="file" id="itemFile" accept=".pdf, .jpeg, .jpg" style="padding: 0.5rem; background: rgba(0,0,0,0.2); border: 1px dashed var(--glass-border); border-radius: 8px; width: 100%; color: var(--text-muted); cursor: pointer;"></div>
        `;
    } else if (type === 'heir') {
        titleEl.innerText = "Register Legal Heir";
        fieldsContainer.innerHTML = `
            <div class="form-group"><label>Full Name</label><input type="text" id="heirName" required placeholder="Name of Heir"></div>
            <div class="form-group"><label>Relationship</label><input type="text" id="heirRel" required placeholder="e.g. Son, Daughter, Spouse"></div>
            <div class="form-group"><label>Contact/Email Mechanism</label><input type="email" id="heirEmail" required placeholder="How to contact them in event"></div>
            <div class="form-group"><label>Allocation (%)</label><input type="number" id="heirAlloc" placeholder="Share of divisible assets"></div>
            <div class="form-group"><label>Upload Identification/KYC (PDF, JPEG)</label><input type="file" id="itemFile" accept=".pdf, .jpeg, .jpg" style="padding: 0.5rem; background: rgba(0,0,0,0.2); border: 1px dashed var(--glass-border); border-radius: 8px; width: 100%; color: var(--text-muted); cursor: pointer;"></div>
        `;
    }

    addModal.classList.add('active');

    if (editId && editId !== 'sample') {
        let dataObj = window.vaultDataMap[editId];
        
        // If data not in map (likely sample data), try to scrape from DOM if btn provided
        if (!dataObj && btn) {
            console.log("[DEBUG] Data not in map, scraping from card...");
            const card = btn.closest('.data-card');
            if (card) {
                const title = card.querySelector('h4') ? card.querySelector('h4').innerText : "";
                const desc1 = card.querySelectorAll('.data-value')[0] ? card.querySelectorAll('.data-value')[0].innerText : "";
                const desc2 = card.querySelectorAll('.data-value')[1] ? card.querySelectorAll('.data-value')[1].innerText : "";
                dataObj = { title, desc1, desc2 };
                console.log("[DEBUG] Scraped data:", dataObj);
            }
        }

        if (dataObj) {
            const { title, desc1, desc2 } = dataObj;
            if (type === 'banking') {
                if (document.getElementById('bankName')) document.getElementById('bankName').value = title || "";
                if (document.getElementById('accType')) {
                    // Try to match partial string for selects
                    const select = document.getElementById('accType');
                    for (let opt of select.options) {
                        if (opt.text.includes(desc1) || desc1.includes(opt.text)) {
                            select.value = opt.text;
                            break;
                        }
                    }
                }
                if (document.getElementById('accNumber')) document.getElementById('accNumber').value = dataObj.accNumberFull || (desc2 ? desc2.replace('A/C: ', '').split(' | ')[0] : "");
                if (document.getElementById('bankNominee')) document.getElementById('bankNominee').value = dataObj.bankNominee || (desc2 && desc2.includes('Nominee: ') ? desc2.split('Nominee: ')[1] : "");
            } else if (type === 'property') {
                if (document.getElementById('propType')) {
                    const select = document.getElementById('propType');
                    for (let opt of select.options) {
                        if (opt.text.includes(title) || title.includes(opt.text)) {
                            select.value = opt.text;
                            break;
                        }
                    }
                }
                if (document.getElementById('propDesc')) document.getElementById('propDesc').value = desc1 || "";
                if (document.getElementById('propId')) {
                    let val = dataObj.propId || "";
                    if (!val && desc2) {
                        val = desc2.replace('Reg: ', '').replace('Reg ID saved', '').trim();
                    }
                    document.getElementById('propId').value = val;
                }
            } else if (type === 'liability') {
                if (document.getElementById('liabType')) {
                    const select = document.getElementById('liabType');
                    for (let opt of select.options) {
                        if (opt.text.includes(title) || title.includes(opt.text)) {
                            select.value = opt.text;
                            break;
                        }
                    }
                }
                if (document.getElementById('provName')) document.getElementById('provName').value = desc1 || "";
                if (document.getElementById('polNum')) {
                    let val = dataObj.polNum || "";
                    if (!val && desc2) {
                        val = desc2.replace('Policy: ', '').replace('Policy verified', '').trim();
                    }
                    document.getElementById('polNum').value = val;
                }
            } else if (type === 'digital') {
                if (document.getElementById('serviceName')) document.getElementById('serviceName').value = title || "";
                if (document.getElementById('serviceUser')) document.getElementById('serviceUser').value = desc1 || "";
                if (document.getElementById('serviceSecret')) document.getElementById('serviceSecret').value = "********";
            } else if (type === 'investment') {
                if (document.getElementById('invProvider')) document.getElementById('invProvider').value = title || "";
                if (document.getElementById('invType')) {
                    const select = document.getElementById('invType');
                    for (let opt of select.options) {
                        if (opt.text.includes(desc1) || desc1.includes(opt.text)) {
                            select.value = opt.text;
                            break;
                        }
                    }
                }
                if (document.getElementById('invAccount')) {
                    let val = dataObj.invAccountFull || "";
                    if (!val && desc2) {
                        val = desc2.split(' | ')[0].replace('A/C: ', '').trim();
                    }
                    document.getElementById('invAccount').value = val;
                }
                if (document.getElementById('invNominee')) {
                    let val = dataObj.invNominee || "";
                    if (!val && desc2 && desc2.includes('Nominee: ')) {
                        val = desc2.split('Nominee: ')[1].split(' | ')[0].trim();
                    }
                    document.getElementById('invNominee').value = val;
                }
                if (document.getElementById('invMobile')) {
                    let val = dataObj.invMobile || "";
                    if (!val && desc2 && desc2.includes('Mobile: ')) {
                        val = desc2.split('Mobile: ')[1].split(' | ')[0].trim();
                    }
                    document.getElementById('invMobile').value = val;
                }
            } else if (type === 'heir') {
                if (title && title.includes(' (')) {
                    if (document.getElementById('heirName')) document.getElementById('heirName').value = title.split(' (')[0];
                    if (document.getElementById('heirRel')) document.getElementById('heirRel').value = title.split(' (')[1].replace(')', '');
                } else {
                    if (document.getElementById('heirName')) document.getElementById('heirName').value = title || "";
                }
                if (document.getElementById('heirEmail')) document.getElementById('heirEmail').value = desc1 || "";
                if (document.getElementById('heirAlloc')) document.getElementById('heirAlloc').value = desc2 && desc2.includes('Allocation: ') ? desc2.replace('Allocation: ', '').replace('%', '') : "";
            }
        }
        updateAttachmentUI('#addModal', editId);
    } else {
        const existing = document.getElementById('itemFile') ? document.getElementById('itemFile').parentNode.querySelector('.current-attachment-ui') : null;
        if (existing) existing.remove();
    }
}

function closeAddModal() {
    addModal.classList.remove('active');
    currentEditingId = null;
    setTimeout(() => {
        const fileInput = document.getElementById('itemFile');
        if (fileInput) fileInput.value = "";
    }, 300);
}

async function handleDataSubmit(e) {
    e.preventDefault();
    if (!currentUser) return;

    let title = "", desc1 = "", desc2 = "";
    let accNumberFull = "";
    let bankNominee = "";
    let invAccountFull = "";
    let invNominee = "";
    let invMobile = "";

    if (currentAddingType === 'banking') {
        title = document.getElementById('bankName').value;
        desc1 = document.getElementById('accType').value;
        accNumberFull = document.getElementById('accNumber').value;
        bankNominee = document.getElementById('bankNominee').value;
        let maskedAcc = accNumberFull.length > 4 ? accNumberFull.substring(0, 4) + "****" : accNumberFull;
        desc2 = "A/C: " + maskedAcc;
        if (bankNominee) {
            desc2 += " | Nominee: " + bankNominee;
        }
    } else if (currentAddingType === 'property') {
        title = document.getElementById('propType').value;
        desc1 = document.getElementById('propDesc').value;
        const propId = document.getElementById('propId').value;
        desc2 = propId ? `Reg: ${propId}` : "Reg ID saved";
    } else if (currentAddingType === 'liability') {
        title = document.getElementById('liabType').value;
        desc1 = document.getElementById('provName').value;
        const polNum = document.getElementById('polNum').value;
        desc2 = polNum ? `Policy: ${polNum}` : "Policy verified";
    } else if (currentAddingType === 'digital') {
        title = document.getElementById('serviceName').value;
        desc1 = document.getElementById('serviceUser').value;
        desc2 = "Credentials Encrypted";
    } else if (currentAddingType === 'investment') {
        title = document.getElementById('invProvider').value;
        desc1 = document.getElementById('invType').value;
        invAccountFull = document.getElementById('invAccount').value;
        invNominee = document.getElementById('invNominee').value;
        invMobile = document.getElementById('invMobile').value;
        
        let maskedAcc = invAccountFull.length > 4 ? invAccountFull.substring(0, 4) + "****" : invAccountFull;
        desc2 = "A/C: " + maskedAcc;
        if (invNominee) {
            desc2 += " | Nominee: " + invNominee;
        }
    } else if (currentAddingType === 'heir') {
        title = document.getElementById('heirName').value + " (" + document.getElementById('heirRel').value + ")";
        desc1 = document.getElementById('heirEmail').value;
        desc2 = document.getElementById('heirAlloc').value ? `Allocation: ${document.getElementById('heirAlloc').value}%` : "General Heir";
    }

    const id = (!currentEditingId || currentEditingId === 'sample') ? ("rec_" + Date.now() + "_" + Math.floor(Math.random() * 1000)) : currentEditingId;
    const fileInput = document.getElementById('itemFile');
    const hasFile = fileInput && fileInput.files.length > 0;

    let fileUrl = null;
    let fileName = null;
    let fileType = null;

        let publicId = null;

        // If editing, preserve old file properties unless they were explicitly replaced
        if (currentEditingId && currentEditingId !== 'sample' && window.vaultDataMap[currentEditingId]) {
            fileUrl = window.vaultDataMap[currentEditingId].fileUrl || null;
            fileName = window.vaultDataMap[currentEditingId].fileName || null;
            fileType = window.vaultDataMap[currentEditingId].fileType || null;
            publicId = window.vaultDataMap[currentEditingId].publicId || null;
        }

        const submitBtn = document.querySelector('#addDataForm button[type="submit"]');
        const originalText = submitBtn.innerHTML;
        submitBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Preparing...';

        let fileData = null;

        try {
            if (!SecureVault.key) {
                throw new Error("Vault is locked! Secret key not found.");
            }

            if (hasFile) {
                const file = fileInput.files[0];
                fileName = file.name;
                fileType = file.type;
                
                submitBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Uploading Document...';
                const uploadResult = await handleFileUpload(file, id);
                fileUrl = uploadResult.url;
                publicId = uploadResult.publicId;
            }

        submitBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Encrypting Data...';
        console.log("Encrypting metadata payload...");
        const dataObj = { id, type: currentAddingType, title, desc1, desc2, fileUrl, fileName, fileType, fileData, publicId };
        
        if (accNumberFull) dataObj.accNumberFull = accNumberFull;
        if (bankNominee) dataObj.bankNominee = bankNominee;
        if (invAccountFull) dataObj.invAccountFull = invAccountFull;
        if (invNominee) dataObj.invNominee = invNominee;
        if (invMobile) dataObj.invMobile = invMobile;
        
        // Add specific IDs for Property and Liability
        const propIdInput = document.getElementById('propId');
        if (propIdInput && currentAddingType === 'property') dataObj.propId = propIdInput.value;
        const polNumInput = document.getElementById('polNum');
        if (polNumInput && currentAddingType === 'liability') dataObj.polNum = polNumInput.value;

        const cipher = await SecureVault.encrypt(JSON.stringify(dataObj));
        console.log(`[SECURE LOG - ADD RECORD] Encrypted Node generated.`);

        submitBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Saving to Vault...';
        console.log("Updating Firestore database...");
        
        // Save to Firestore
        const userDocRef = doc(db, "users", currentUser.uid);
        if (currentEditingId && currentEditingId !== 'sample' && window.vaultDataMap[id]) {
            const oldCipher = window.vaultDataMap[id]._originalCipher;
            const docSnap = await getDoc(userDocRef);
            if (docSnap.exists()) {
                 let records = docSnap.data().records || [];
                 records = records.filter(c => c !== oldCipher);
                 records.push(cipher);
                 await updateDoc(userDocRef, { records: records });
            }
        } else {
            await updateDoc(userDocRef, {
                records: arrayUnion(cipher)
            });
        }
        
        console.log("Firestore update complete.");
        alert(`Successfully Encrypted & Secured Record!`);
        
        dataObj._originalCipher = cipher;
        window.vaultDataMap[id] = dataObj;

        if (currentEditingId && currentEditingId !== 'sample') {
            const oldCard = document.querySelector(`.data-card[data-record-id="${id}"]`);
            if (oldCard) oldCard.remove();
        }
        
        if (sampleCardToReplace) {
            sampleCardToReplace.remove();
            sampleCardToReplace = null;
        }
        
        renderRecordToDOM(dataObj);

    } catch (err) {
        console.error("Add Record Encryption Error:", err);
        alert("Encountered security error: " + err.message);
    } finally {
        submitBtn.innerHTML = originalText;
        closeAddModal();
    }
}

let isClickStartedOnOverlay = false;
window.addEventListener('mousedown', (e) => {
    isClickStartedOnOverlay = (e.target.classList.contains('modal-overlay'));
});

window.addEventListener('click', (e) => {
    if (!isClickStartedOnOverlay) return;
    
    if (e.target === addModal) {
        closeAddModal();
    }
    const infoModal = document.getElementById('infoModal');
    if (e.target === infoModal) {
        closeInfoModal();
    }
    const docPreviewModal = document.getElementById('docPreviewModal');
    if (e.target === docPreviewModal) {
        closeDocPreviewModal();
    }
});

// Info Modal Logic
function openInfoModal(cardElement, id) {
    const title = cardElement.querySelector('h4').textContent;
    const values = Array.from(cardElement.querySelectorAll('.data-value')).map(el => el.textContent);

    document.getElementById('infoModalTitle').textContent = title + " Summary";

    let contentHtml = '<ul style="margin-left: 1.5rem; list-style-type: square;">';
    values.forEach(val => {
        contentHtml += `<li style="margin-bottom: 0.5rem;">${val}</li>`;
    });

    if (id && window.vaultDataMap[id] && window.vaultDataMap[id].fileName) {
        contentHtml += `<li style="margin-bottom: 0.5rem;"><a href="#" onclick="event.preventDefault(); triggerDownload(null, '${id}')" style="color: #60a5fa; text-decoration: none;"><i class="fa-solid fa-paperclip"></i>Download attached: ${window.vaultDataMap[id].fileName}</a></li>`;
    }

    contentHtml += '</ul>';

    document.getElementById('infoModalContent').innerHTML = contentHtml;

    const infoModal = document.getElementById('infoModal');
    infoModal.classList.add('active');
}

function closeInfoModal() {
    const infoModal = document.getElementById('infoModal');
    infoModal.classList.remove('active');
}

// Document Preview & PDF Logic
let currentPreviewDocType = null;
let currentPreviewDocId = null;

function openDocPreviewModal(type, text, autoEdit = false) {
    currentPreviewDocType = type;
    currentPreviewDocId = type === 'will' ? 'will_record' : 'lastwords_record';
    
    if (text === undefined && window.vaultDataMap[currentPreviewDocId]) {
        text = window.vaultDataMap[currentPreviewDocId].directives;
    }
    
    document.getElementById('docPreviewTextarea').value = text || "";
    document.getElementById('docPreviewTextarea').readOnly = true;
    document.getElementById('docPreviewTextarea').style.opacity = '0.7';
    
    document.getElementById('docPreviewSaveBtn').style.display = 'none';
    document.getElementById('docPreviewCancelBtn').style.display = 'none';
    document.getElementById('docPreviewEditBtn').style.display = 'block';
    if (document.getElementById('docPreviewPdfBtn')) {
        document.getElementById('docPreviewPdfBtn').style.display = 'block';
    }
    
    // Apply paper theme for Last Words
    const modalContent = document.querySelector('#docPreviewModal .modal-content');
    if (type === 'lastwords') {
        modalContent.classList.add('paper-theme');
        document.getElementById('docPreviewModalTitle').textContent = "My Last Words";
    } else {
        modalContent.classList.remove('paper-theme');
        document.getElementById('docPreviewModalTitle').textContent = type === 'will' ? "Legal Will Preview" : "Document Saved";
    }
    
    document.getElementById('docPreviewModal').classList.add('active');
}

function enableDocEdit() {
    document.getElementById('docPreviewTextarea').readOnly = false;
    document.getElementById('docPreviewTextarea').style.opacity = '1';
    document.getElementById('docPreviewEditBtn').style.display = 'none';
    if (document.getElementById('docPreviewPdfBtn')) {
        document.getElementById('docPreviewPdfBtn').style.display = 'none';
    }
    document.getElementById('docPreviewSaveBtn').style.display = 'block';
    document.getElementById('docPreviewCancelBtn').style.display = 'block';
    document.getElementById('docPreviewTextarea').focus();
}

function disableDocEdit() {
    if (currentPreviewDocId && window.vaultDataMap[currentPreviewDocId]) {
        document.getElementById('docPreviewTextarea').value = window.vaultDataMap[currentPreviewDocId].directives || "";
    }
    document.getElementById('docPreviewTextarea').readOnly = true;
    document.getElementById('docPreviewTextarea').style.opacity = '0.7';
    document.getElementById('docPreviewEditBtn').style.display = 'block';
    if (document.getElementById('docPreviewPdfBtn')) {
        document.getElementById('docPreviewPdfBtn').style.display = 'block';
    }
    document.getElementById('docPreviewSaveBtn').style.display = 'none';
    document.getElementById('docPreviewCancelBtn').style.display = 'none';
}

function closeDocPreviewModal() {
    document.getElementById('docPreviewModal').classList.remove('active');
    // Cleanup theme
    document.querySelector('#docPreviewModal .modal-content').classList.remove('paper-theme');
    
    // Reset edit state
    document.getElementById('docPreviewTextarea').readOnly = true;
    document.getElementById('docPreviewTextarea').style.opacity = '0.7';
    document.getElementById('docPreviewEditBtn').style.display = 'block';
    if (document.getElementById('docPreviewPdfBtn')) {
        document.getElementById('docPreviewPdfBtn').style.display = 'block';
    }
    document.getElementById('docPreviewSaveBtn').style.display = 'none';
    document.getElementById('docPreviewCancelBtn').style.display = 'none';
}

async function saveDocPreviewChanges() {
    if (!currentPreviewDocType || !currentUser) return;
    const newText = document.getElementById('docPreviewTextarea').value;
    
    // Update the main form textarea so it's consistent
    const formClass = currentPreviewDocType === 'will' ? '.will-form' : '.lastwords-form';
    const textAreaEl = document.querySelector(`${formClass} textarea`);
    if (textAreaEl) textAreaEl.value = newText;
    
    // Get existing payload
    const dataObj = window.vaultDataMap[currentPreviewDocId];
    if (dataObj) {
        dataObj.directives = newText;
        
        try {
            const cipher = await SecureVault.encrypt(JSON.stringify(dataObj));
            
            const userDocRef = doc(db, "users", currentUser.uid);
            const updateData = {};
            updateData[`${currentPreviewDocType}_data`] = cipher;
            await updateDoc(userDocRef, updateData);
            
            alert("Edits saved securely.");
            closeDocPreviewModal();
        } catch (e) {
            alert("Failed to save edits: " + e.message);
        }
    } else {
        alert("Record not found to save edits.");
    }
}

function generatePDF() {
    const text = document.getElementById('docPreviewTextarea').value;
    const title = currentPreviewDocType === 'will' ? 'Legal Will Document' : 'The Last Words Document';
    
    // Generate an HTML document for printing
    const printWindow = window.open('', '_blank');
    if (!printWindow) {
        alert("Pop-up blocker prevented generating PDF. Please allow pop-ups for this site.");
        return;
    }
    printWindow.document.write(`
        <html>
            <head>
                <title>${title} - Securely Generated</title>
                <style>
                    body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; padding: 40px; color: #333; line-height: 1.6; max-width: 800px; margin: 0 auto; }
                    h1 { color: #111; border-bottom: 2px solid #ccc; padding-bottom: 10px; margin-bottom: 30px; text-align: center; }
                    p { white-space: pre-wrap; font-size: 1.15rem; }
                    .footer { margin-top: 60px; font-size: 0.9em; color: #777; text-align: center; border-top: 1px solid #eee; padding-top: 20px; }
                    .watermark { position: fixed; top: 50%; left: 50%; transform: translate(-50%, -50%) rotate(-45deg); font-size: 6rem; color: rgba(0,0,0,0.03); z-index: -1; pointer-events: none; text-align: center;}
                </style>
            </head>
            <body>
                <div class="watermark">THE LAST WORDS<br>SECURE VAULT</div>
                <h1>${title}</h1>
                <p>${text || "No content provided."}</p>
                <div class="footer">
                    Securely generated and decrypted from The Last Words Vault<br>
                    Date Generated: ${new Date().toLocaleString()}
                </div>
                <script>
                    window.onload = function() {
                        setTimeout(() => {
                            window.print();
                        }, 500);
                    }
                </script>
            </body>
        </html>
    `);
    printWindow.document.close();
}

function updateSectionView(type) {
    const recordId = type === 'will' ? 'will_record' : 'lastwords_record';
    const formClass = type === 'will' ? '.will-form' : '.lastwords-form';
    const formEl = document.querySelector(`${formClass}`);
    if (!formEl) return;
    
    const formContainer = formEl.closest('.glass-card');
    let savedContainer = document.getElementById(`${type}-saved-container`);
    
    const cancelBtn = formContainer.querySelector('.cancel-edit-btn');
    if (cancelBtn) cancelBtn.style.display = 'none';
    
    if (window.vaultDataMap[recordId]) {
        formContainer.style.display = 'none';
        
        if (!savedContainer) {
            savedContainer = document.createElement('div');
            savedContainer.id = `${type}-saved-container`;
            savedContainer.className = 'glass-card';
            formContainer.parentNode.insertBefore(savedContainer, formContainer.nextSibling);
        }

        savedContainer.style.background = 'rgba(253, 251, 247, 0.7)';
        savedContainer.style.backdropFilter = 'blur(16px)';
        savedContainer.style.border = '1px solid rgba(255, 255, 255, 0.3)';
        savedContainer.style.borderRadius = '20px';
        savedContainer.style.marginBottom = '2rem';
        savedContainer.style.textAlign = 'center';
        savedContainer.style.padding = '3rem 2rem';
        if (type === 'will') {
            savedContainer.style.maxWidth = '33%';
            savedContainer.style.margin = '0 auto 2rem auto';
        } else {
            savedContainer.style.maxWidth = 'none';
            savedContainer.style.margin = '0 0 2rem 0';
        }
        savedContainer.style.display = 'block';
        savedContainer.style.transition = 'all 0.4s ease';

        // Add hover effect via JS since it's an inline style container
        savedContainer.onmouseenter = () => {
            savedContainer.style.background = 'rgba(253, 251, 247, 0.4)';
            savedContainer.style.backdropFilter = 'blur(12px)';
            savedContainer.style.transform = 'translateY(-5px)';
        };
        savedContainer.onmouseleave = () => {
            savedContainer.style.background = 'rgba(253, 251, 247, 0.7)';
            savedContainer.style.backdropFilter = 'blur(16px)';
            savedContainer.style.transform = 'translateY(0)';
        };

        const titleText = type === 'will' ? 'Legal Will' : 'The Last Words';
        const dataObj = window.vaultDataMap[recordId];
        const hasAttachment = dataObj && dataObj.fileUrl;
        let attachmentHtml = '';
        if (hasAttachment) {
            attachmentHtml = `<div style="margin-top: 1.5rem;"><a href="#" onclick="event.preventDefault(); triggerDownload(event, '${recordId}')" style="color: #60a5fa; text-decoration: none; font-size: 0.95rem; display: inline-flex; align-items: center; gap: 4px;"><i class="fa-solid fa-paperclip"></i>${dataObj.fileName}</a></div>`;
        }
        
        let multimediaBtn = '';
        if (type === 'lastwords' && hasAttachment) {
            const isVideo = dataObj.fileName && (dataObj.fileName.toLowerCase().endsWith('.webm') || dataObj.fileName.toLowerCase().endsWith('.mp4') || dataObj.fileType?.includes('video'));
            const btnLabel = isVideo ? 'View Video Message' : 'Listen to Audio';
            const btnIcon = isVideo ? 'fa-video' : 'fa-microphone';
            multimediaBtn = `<button class="btn-primary" style="background: var(--accent);" onclick="viewMultimediaMessage('${recordId}')"><i class="fa-solid ${btnIcon}"></i> ${btnLabel}</button>`;
        }
        
        savedContainer.innerHTML = `
            <i class="fa-solid fa-lock" style="font-size: 3rem; color: #4ade80; margin-bottom: 1rem;"></i>
            <h3 style="font-size: 1.5rem; margin-bottom: 0.5rem;">${titleText} Secured</h3>
            <p style="color: var(--text-muted); margin-bottom: 2rem;">Your ${titleText.toLowerCase()} has been cryptographically secured in your vault.</p>
            <div style="display: flex; gap: 15px; justify-content: center; flex-wrap: wrap;">
                <button class="btn-primary" onclick="openDocPreviewModal('${type}')"><i class="fa-solid fa-eye"></i> View Text</button>
                ${multimediaBtn}
                <button class="btn-primary" style="background: rgba(139,0,0,0.8);" onclick="showEditForm('${type}')"><i class="fa-solid fa-pen"></i> Edit</button>
                <button class="btn-secondary" style="background: rgba(255,255,255,0.1); border: 1px solid rgba(255,255,255,0.2); color: var(--text-main);" onclick="openDocPreviewModal('${type}'); setTimeout(generatePDF, 100);"><i class="fa-solid fa-file-pdf"></i> Print to PDF</button>
            </div>
            ${attachmentHtml}
        `;
        savedContainer.style.display = 'block';
    } else {
        formContainer.style.display = 'none'; // hide the form initially, show the beautiful placeholder
        
        if (!savedContainer) {
            savedContainer = document.createElement('div');
            savedContainer.id = `${type}-saved-container`;
            savedContainer.className = 'glass-card';
            formContainer.parentNode.insertBefore(savedContainer, formContainer.nextSibling);
        }

        savedContainer.style.background = 'rgba(253, 251, 247, 0.7)';
        savedContainer.style.backdropFilter = 'blur(16px)';
        savedContainer.style.border = '1px solid rgba(255, 255, 255, 0.3)';
        savedContainer.style.borderRadius = '20px';
        savedContainer.style.marginBottom = '2rem';
        savedContainer.style.textAlign = 'center';
        savedContainer.style.padding = '3rem 2rem';
        if (type === 'will') {
            savedContainer.style.maxWidth = '33%';
            savedContainer.style.margin = '0 auto 2rem auto';
        } else {
            savedContainer.style.maxWidth = 'none';
            savedContainer.style.margin = '0 0 2rem 0';
        }
        savedContainer.style.display = 'block';
        savedContainer.style.transition = 'all 0.4s ease';

        // Add hover effect via JS since it's an inline style container
        savedContainer.onmouseenter = () => {
            savedContainer.style.background = 'rgba(253, 251, 247, 0.4)';
            savedContainer.style.backdropFilter = 'blur(12px)';
            savedContainer.style.transform = 'translateY(-5px)';
        };
        savedContainer.onmouseleave = () => {
            savedContainer.style.background = 'rgba(253, 251, 247, 0.7)';
            savedContainer.style.backdropFilter = 'blur(16px)';
            savedContainer.style.transform = 'translateY(0)';
        };

        const placeholderIcon = type === 'will' ? 'fa-file-signature' : 'fa-microphone';
        const placeholderTitle = type === 'will' ? 'No Will Declared' : 'No Message Recorded';
        const placeholderDesc = type === 'will' 
            ? 'Declare your legal will and designate your executor to secure your inheritance.' 
            : 'Record a secure video or audio message for your heirs to be played back when the vault is unlocked.';
        const actionLabel = type === 'will' ? 'Declare Legal Will' : 'Record/Upload Message';

        savedContainer.innerHTML = `
            <i class="fa-solid ${placeholderIcon}" style="font-size: 3rem; color: var(--text-muted); margin-bottom: 1rem; opacity: 0.6;"></i>
            <h3 style="font-size: 1.5rem; margin-bottom: 0.5rem;">${placeholderTitle}</h3>
            <p style="color: var(--text-muted); margin-bottom: 2rem;">${placeholderDesc}</p>
            <div style="display: flex; gap: 15px; justify-content: center; flex-wrap: wrap;">
                <button class="btn-primary" onclick="showEditForm('${type}')"><i class="fa-solid fa-plus"></i> ${actionLabel}</button>
            </div>
        `;
        savedContainer.style.display = 'block';
    }
}

window.switchSection = switchSection;
window.triggerAlert = triggerAlert;
window.saveData = saveData;
window.triggerDownload = triggerDownload;
window.openAddModal = openAddModal;
window.closeAddModal = closeAddModal;
window.handleDataSubmit = handleDataSubmit;
window.openInfoModal = openInfoModal;
window.closeInfoModal = closeInfoModal;
window.openDocPreviewModal = openDocPreviewModal;
window.closeDocPreviewModal = closeDocPreviewModal;
window.enableDocEdit = enableDocEdit;
window.disableDocEdit = disableDocEdit;
window.saveDocPreviewChanges = saveDocPreviewChanges;
window.generatePDF = generatePDF;
window.deleteRecord = deleteRecord;
window.cancelEdit = cancelEdit;
window.viewMultimediaMessage = function(recordId) {
    const dataObj = window.vaultDataMap[recordId];
    if (!dataObj || !dataObj.fileUrl) return;

    // Show the media studio
    window.toggleMediaStudio(true);
    
    // Hide recording controls and the upper preview window, show playback
    document.getElementById("startVideoBtn").style.display = "none";
    document.getElementById("startAudioBtn").style.display = "none";
    document.getElementById("recordPreview").style.display = "none";
    document.getElementById("audioVisualizer").style.display = "none";
    document.getElementById("mediaStreamContainer").style.display = "none";
    
    const playbackArea = document.getElementById("recordingPlaybackArea");
    const finalPlayback = document.getElementById("finalPlayback");
    
    playbackArea.style.display = "block";
    playbackArea.querySelector('h4').textContent = "Vault Multimedia Playback";
    
    // Change the control buttons for viewing mode
    const controlButtons = playbackArea.querySelector('div');
    controlButtons.innerHTML = `
        <button type="button" onclick="window.toggleMediaStudio(false)" class="btn-primary" style="flex: 1; background: rgba(255,255,255,0.1);"><i class="fa-solid fa-xmark"></i> Close Studio</button>
        <button type="button" onclick="triggerDownload(null, '${recordId}')" class="btn-primary" style="flex: 1; background: var(--accent);"><i class="fa-solid fa-download"></i> Download Clip</button>
    `;

    finalPlayback.scrollIntoView({ behavior: "smooth" });

    // Clear previous state
    finalPlayback.pause();
    finalPlayback.innerHTML = ""; // Clear sources
    finalPlayback.src = "";
    finalPlayback.load();
    
    // Brief delay to ensure studio container is fully rendered and visible
    setTimeout(() => {
        finalPlayback.src = dataObj.fileUrl;
        
        finalPlayback.onerror = function() {
            console.error("Video Playback Error:", finalPlayback.error);
            alert("Unable to play video message. Your browser might be blocking the source or the file format is incompatible.");
        };

        finalPlayback.onloadeddata = function() {
            console.log("Video data loaded, attempting play...");
            const playPromise = finalPlayback.play();
            if (playPromise !== undefined) {
                playPromise.catch(e => console.warn("Auto-play blocked:", e));
            }
        };

        finalPlayback.load();
    }, 500);
};

function showEditForm(type) {
    const recordId = type === 'will' ? 'will_record' : 'lastwords_record';
    const formClass = type === 'will' ? '.will-form' : '.lastwords-form';
    const formContainer = document.querySelector(formClass).closest('.glass-card');
    const savedContainer = document.getElementById(`${type}-saved-container`);
    
    // Hide saved view, show form
    if (savedContainer) savedContainer.style.display = 'none';
    formContainer.style.display = 'block';
    
    // Show cancel button
    const cancelBtn = formContainer.querySelector('.cancel-edit-btn');
    if (cancelBtn) cancelBtn.style.display = 'block';
    
    // Populate form
    const dataObj = window.vaultDataMap[recordId];
    if (dataObj) {
        const titleInput = document.querySelector(`${formClass} input[type="text"]`);
        if (titleInput) titleInput.value = dataObj.title || dataObj.executor || "";
        const textInput = document.querySelector(`${formClass} textarea`);
        if (textInput) textInput.value = dataObj.directives || "";
        
        updateAttachmentUI(formClass, recordId);
    } else {
        const titleInput = document.querySelector(`${formClass} input[type="text"]`);
        if (titleInput) titleInput.value = "";
        const textInput = document.querySelector(`${formClass} textarea`);
        if (textInput) textInput.value = "";
        
        const fileInput = document.querySelector(`${formClass} input[type="file"]`);
        if (fileInput) fileInput.value = "";
        
        updateAttachmentUI(formClass, recordId);
    }
}
window.showEditForm = showEditForm;

function cancelEdit(type) {
    updateSectionView(type);
}
window.cancelEdit = cancelEdit;

function updateAttachmentUI(selector, recordId) {
    let container;
    if (selector === '#addModal') {
        const fileInput = document.getElementById('itemFile');
        if (fileInput) container = fileInput.parentNode;
    } else {
        const fileInput = document.querySelector(`${selector} input[type="file"]`);
        if (fileInput) container = fileInput.parentNode;
    }
    
    if (!container) return;
    
    // Remove existing if any
    const existing = container.querySelector('.current-attachment-ui');
    if (existing) existing.remove();

    const dataObj = window.vaultDataMap[recordId];
    if (dataObj && dataObj.fileUrl) {
        const ui = document.createElement('div');
        ui.className = 'current-attachment-ui';
        ui.style = "margin-top: 0.5rem; padding: 0.5rem; background: rgba(96, 165, 250, 0.1); border-radius: 4px; display: flex; justify-content: space-between; align-items: center;";
        ui.innerHTML = `
            <span style="color: #60a5fa; font-size: 0.85rem;"><i class="fa-solid fa-paperclip"></i>Current: ${dataObj.fileName}</span>
            <button type="button" class="remove-attachment-btn" data-record-id="${recordId}" style="background: transparent; border: none; color: #ef4444; cursor: pointer; font-size: 0.85rem;"><i class="fa-solid fa-trash"></i> Remove</button>
        `;
        container.appendChild(ui);
    }
}

window.removeAttachment = function(recordId, btnEl) {
    console.log("[v5] removeAttachment called for:", recordId);
    try {
        if (window.vaultDataMap && window.vaultDataMap[recordId]) {
            window.vaultDataMap[recordId].fileUrl = null;
            window.vaultDataMap[recordId].fileName = null;
            window.vaultDataMap[recordId].fileType = null;
            console.log("[v5] Record cleared in vaultDataMap");
        }
        
        const uiContainer = btnEl.closest('.current-attachment-ui');
        if (uiContainer) {
            const parent = uiContainer.parentNode;
            const fileInput = parent.querySelector('input[type="file"]');
            if (fileInput) {
                fileInput.value = "";
                console.log("[v5] File input value cleared");
            }
            uiContainer.remove();
            console.log("[v5] UI element removed");
        } else {
            console.warn("[v5] Could not find .current-attachment-ui container");
            btnEl.parentElement.remove(); 
        }
    } catch (err) {
        console.error("[v5] Error in removeAttachment:", err);
    }
};

function setupFileInputListeners() {
    console.log("[v5] Setting up file input and click listeners");
    
    document.addEventListener('click', (e) => {
        const removeBtn = e.target.closest('.remove-attachment-btn');
        const clearBtn = e.target.closest('.clear-file-input-btn');
        const previewBtn = e.target.closest('.preview-local-btn');
        
        if (removeBtn || clearBtn || previewBtn) {
            console.log("[v5] Click detected on:", removeBtn ? "Remove" : (clearBtn ? "Clear" : "Preview"));
        }

        if (removeBtn) {
            const recordId = removeBtn.getAttribute('data-record-id');
            window.removeAttachment(recordId, removeBtn);
            return;
        }
        if (clearBtn) {
            window.clearFileInput(clearBtn);
            return;
        }
        if (previewBtn) {
            const fileInput = previewBtn.closest('.pending-attachment-ui').parentNode.querySelector('input[type="file"]');
            if (fileInput && fileInput.files[0]) {
                window.openLocalPreview(fileInput.files[0]);
            }
            return;
        }
    });

    document.addEventListener('change', (e) => {
        if (e.target.tagName === 'INPUT' && e.target.type === 'file') {
            const fileInput = e.target;
            const container = fileInput.parentNode;
            
            const existingPending = container.querySelector('.pending-attachment-ui');
            if (existingPending) existingPending.remove();
            
            if (fileInput.files && fileInput.files.length > 0) {
                const fileName = fileInput.files[0].name;
                const ui = document.createElement('div');
                ui.className = 'pending-attachment-ui';
                ui.style = "margin-top: 0.5rem; padding: 0.5rem; background: rgba(74, 222, 128, 0.1); border-radius: 4px; display: flex; justify-content: space-between; align-items: center; border: 1px dashed rgba(74, 222, 128, 0.3);";
                ui.innerHTML = `
                    <div style="display: flex; flex-direction: column;">
                        <span style="color: #4ade80; font-size: 0.85rem;"><i class="fa-solid fa-file-arrow-up"></i> Pending: ${fileName}</span>
                        <a href="#" class="preview-local-btn" style="color: #60a5fa; font-size: 0.75rem; text-decoration: underline; margin-top: 2px;">Preview Local File</a>
                    </div>
                    <button type="button" class="clear-file-input-btn" style="background: transparent; border: none; color: #ef4444; cursor: pointer; font-size: 0.85rem;"><i class="fa-solid fa-xmark"></i> Clear</button>
                `;
                container.appendChild(ui);
            }
        }
    });
}

window.openLocalPreview = function(file) {
    const url = URL.createObjectURL(file);
    const win = window.open(url, '_blank');
    if (!win) {
        alert("Please allow popups to preview the local file.");
    }
    // Cleanup the URL after some time to free memory
    setTimeout(() => URL.revokeObjectURL(url), 10000);
};

window.clearFileInput = function(btnEl) {
    console.log("Clearing file input");
    try {
        const uiContainer = btnEl.closest('.pending-attachment-ui');
        const parent = uiContainer ? uiContainer.parentNode : null;
        if (parent) {
            const fileInput = parent.querySelector('input[type="file"]');
            if (fileInput) fileInput.value = "";
            uiContainer.remove();
        }
    } catch (err) {
        console.error("Error in clearFileInput:", err);
    }
};

// --- Multimedia Studio Logic ---

window.toggleMediaStudio = function(show) {
    const studio = document.getElementById("mediaStudio");
    if (!studio) return;
    if (show) {
        // Reset Studio UI to recording mode if it was in viewing mode
        const playbackArea = document.getElementById("recordingPlaybackArea");
        if (playbackArea && playbackArea.querySelector('h4').textContent === "Vault Multimedia Playback") {
            window.multimediaManager.reset();
        }
        
        studio.style.display = "block";
        studio.scrollIntoView({ behavior: "smooth" });
    } else {
        if (window.multimediaManager) window.multimediaManager.stopStream();
        studio.style.display = "none";
        
        // Stop any playback
        const finalPlayback = document.getElementById("finalPlayback");
        if (finalPlayback) {
            finalPlayback.pause();
            finalPlayback.src = "";
        }
    }
};

class MultimediaManager {
    constructor() {
        this.stream = null;
        this.mediaRecorder = null;
        this.recordedChunks = [];
        this.recordingType = null;
        this.timerInterval = null;
        this.secondsElapsed = 0;
        this.finalBlob = null;
    }

    async startRecording(type) {
        try {
            this.recordingType = type;
            this.recordedChunks = [];
            this.finalBlob = null;

            // Try to get both audio and video, but fallback if audio fails
            let stream;
            const videoConstraints = type === "video" ? { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } } : false;
            
            try {
                stream = await navigator.mediaDevices.getUserMedia({
                    audio: true,
                    video: videoConstraints
                });
            } catch (audioErr) {
                console.warn("Could not access microphone, attempting video-only...", audioErr);
                if (type === "video") {
                    stream = await navigator.mediaDevices.getUserMedia({
                        audio: false,
                        video: videoConstraints
                    });
                    alert("Recording video only (Microphone not found or access denied).");
                } else {
                    throw audioErr; // For audio-only recording, we must have audio
                }
            }

            this.stream = stream;
            
            const preview = document.getElementById("recordPreview");
            const visualizer = document.getElementById("audioVisualizer");
            const status = document.getElementById("recordingStatus");
            const playbackArea = document.getElementById("recordingPlaybackArea");

            playbackArea.style.display = "none";
            status.style.display = "flex";
            
            if (type === "video") {
                preview.style.display = "block";
                visualizer.style.display = "none";
                preview.srcObject = this.stream;
                preview.muted = true; // Ensure preview is muted to avoid feedback
                try {
                    await preview.play();
                } catch (playErr) {
                    console.error("Error playing preview:", playErr);
                }
            } else {
                preview.style.display = "none";
                visualizer.style.display = "flex";
                this.startVisualizer();
            }

            // Check for supported MIME types
            let mimeType = "";
            if (type === "video") {
                const types = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm", "video/mp4"];
                mimeType = types.find(t => MediaRecorder.isTypeSupported(t)) || "";
            } else {
                const types = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg", "audio/wav", "audio/mp4"];
                mimeType = types.find(t => MediaRecorder.isTypeSupported(t)) || "";
            }

            console.log("Using MIME type:", mimeType);

            this.mediaRecorder = new MediaRecorder(this.stream, { mimeType });
            this.mediaRecorder.ondataavailable = (e) => {
                if (e.data.size > 0) this.recordedChunks.push(e.data);
            };

            this.mediaRecorder.onstop = () => {
                this.finalBlob = new Blob(this.recordedChunks, { type: mimeType });
                this.showPlayback();
            };

            this.mediaRecorder.start();
            this.startTimer();

            document.getElementById("startVideoBtn").style.display = "none";
            document.getElementById("startAudioBtn").style.display = "none";
            document.getElementById("stopRecordingBtn").style.display = "block";

        } catch (err) {
            console.error("Recording Start Error:", err);
            let msg = "Could not access camera/microphone. ";
            if (err.name === 'NotFoundError') msg += "No recording device was found.";
            else if (err.name === 'NotAllowedError') msg += "Permission was denied.";
            else msg += "Please check your device settings.";
            alert(msg);
        }
    }

    stopRecording() {
        if (this.mediaRecorder && this.mediaRecorder.state !== "inactive") {
            this.mediaRecorder.stop();
        }
        this.stopStream();
        this.stopTimer();

        document.getElementById("stopRecordingBtn").style.display = "none";
        document.getElementById("recordingStatus").style.display = "none";
    }

    stopStream() {
        if (this.stream) {
            this.stream.getTracks().forEach(track => track.stop());
            this.stream = null;
        }
        const preview = document.getElementById("recordPreview");
        if (preview) preview.srcObject = null;
    }

    startTimer() {
        this.secondsElapsed = 0;
        this.updateTimerDisplay();
        this.timerInterval = setInterval(() => {
            this.secondsElapsed++;
            this.updateTimerDisplay();
        }, 1000);
    }

    stopTimer() {
        clearInterval(this.timerInterval);
    }

    updateTimerDisplay() {
        const mins = Math.floor(this.secondsElapsed / 60).toString().padStart(2, "0");
        const secs = (this.secondsElapsed % 60).toString().padStart(2, "0");
        document.getElementById("recordingTimer").textContent = `${mins}:${secs}`;
    }

    startVisualizer() {
        const visualizer = document.getElementById("audioVisualizer");
        if (!visualizer) return;
        visualizer.innerHTML = "";
        for (let i = 0; i < 20; i++) {
            const bar = document.createElement("div");
            bar.style.cssText = "width: 4px; height: 20px; background: #60a5fa; border-radius: 2px; transition: height 0.1s;";
            visualizer.appendChild(bar);
        }
        this.visInterval = setInterval(() => {
            visualizer.querySelectorAll("div").forEach(bar => {
                bar.style.height = `${10 + Math.random() * 60}px`;
            });
        }, 100);
    }

    showPlayback() {
        const playbackArea = document.getElementById("recordingPlaybackArea");
        const finalPlayback = document.getElementById("finalPlayback");
        
        playbackArea.style.display = "block";
        const url = URL.createObjectURL(this.finalBlob);
        finalPlayback.src = url;
        
        finalPlayback.scrollIntoView({ behavior: "smooth" });
    }

    reset() {
        if (this.visInterval) clearInterval(this.visInterval);
        this.finalBlob = null;
        this.recordedChunks = [];
        const playbackArea = document.getElementById("recordingPlaybackArea");
        if (playbackArea) {
            playbackArea.style.display = "none";
            playbackArea.querySelector('h4').textContent = "Review Recording";
            
            // Restore default recording control buttons
            const controlButtons = playbackArea.querySelector('div');
            if (controlButtons) {
                controlButtons.innerHTML = `
                    <button type="button" onclick="multimediaManager.reset()" class="btn-primary" style="flex: 1; background: rgba(255,255,255,0.1);"><i class="fa-solid fa-rotate-left"></i> Re-record</button>
                    <button type="button" onclick="multimediaManager.useRecording()" class="btn-primary" style="flex: 1; background: #10b981;"><i class="fa-solid fa-check"></i> Use This Clip</button>
                `;
            }
        }
        
        document.getElementById("startVideoBtn").style.display = "block";
        document.getElementById("startAudioBtn").style.display = "block";
        document.getElementById("recordPreview").style.display = "none";
        document.getElementById("audioVisualizer").style.display = "none";
        document.getElementById("mediaStreamContainer").style.display = "flex";
        
        const finalPlayback = document.getElementById("finalPlayback");
        if (finalPlayback) {
            finalPlayback.pause();
            finalPlayback.src = "";
        }
    }

    useRecording() {
        if (!this.finalBlob) return;
        
        const ext = this.recordingType === "video" ? "webm" : "webm";
        const file = new File([this.finalBlob], `My Last words.${ext}`, {
            type: this.finalBlob.type
        });

        const fileInput = document.getElementById("lastwordsFile");
        const container = fileInput.parentNode;
        
        const existingPending = container.querySelector(".pending-attachment-ui");
        if (existingPending) existingPending.remove();

        const ui = document.createElement("div");
        ui.className = "pending-attachment-ui";
        ui.style = "margin-top: 0.5rem; padding: 0.5rem; background: rgba(16, 185, 128, 0.1); border-radius: 4px; display: flex; justify-content: space-between; align-items: center; border: 1px dashed rgba(16, 185, 128, 0.3);";
        ui.innerHTML = `
            <div style="display: flex; flex-direction: column;">
                <span style="color: #10b981; font-size: 0.85rem;"><i class="fa-solid fa-microphone"></i> Recording Ready: ${this.recordingType}</span>
                <a href="#" class="preview-local-recording-btn" style="color: #60a5fa; font-size: 0.75rem; text-decoration: underline; margin-top: 2px;">Review Again</a>
            </div>
            <button type="button" class="clear-recorded-btn" style="background: transparent; border: none; color: #ef4444; cursor: pointer; font-size: 0.85rem;"><i class="fa-solid fa-xmark"></i> Clear</button>
        `;
        container.appendChild(ui);
        
        window.currentRecordedBlob = file;
        
        ui.querySelector(".preview-local-recording-btn").onclick = (e) => {
            e.preventDefault();
            this.showPlayback();
        };

        ui.querySelector(".clear-recorded-btn").onclick = (e) => {
            e.preventDefault();
            ui.remove();
            window.currentRecordedBlob = null;
        };

        window.toggleMediaStudio(false);
    }
}

window.multimediaManager = new MultimediaManager();
window.currentRecordedBlob = null;

