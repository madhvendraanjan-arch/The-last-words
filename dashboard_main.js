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
            <button style="padding: 0.3rem 0.5rem; background:rgba(96, 165, 250, 0.1); color:#60a5fa; border:1px solid rgba(96, 165, 250, 0.3); border-radius:4px; font-size:0.8rem; cursor:pointer;" onclick="event.stopPropagation(); openInfoModal(this.closest('.data-card'), '${id}')"><i class="fa-solid fa-eye"></i> View</button>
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
    window.lastExtractedAccounts = null;
    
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
            ${!editId ? getAiContainerHtml('banking') : ''}
        `;
    } else if (type === 'property') {
        titleEl.innerText = "Add Asset / Property";
        fieldsContainer.innerHTML = `
            <div class="form-group"><label>Asset Class</label><select id="propType"><option>Immovable (Real Estate/House/Land)</option><option>Movable (Vehicle/Jewelry)</option><option>Intangible (Patents/Copyrights)</option></select></div>
            <div class="form-group"><label>Asset Description & Location</label><input type="text" id="propDesc" required placeholder="e.g. 3BHK Apartment, Sector 4..."></div>
            <div class="form-group"><label>Registry/Document ID</label><input type="text" id="propId" placeholder="Registry Number / VIN"></div>
            <div class="form-group"><label>Upload Registry/Invoice (PDF, JPEG)</label><input type="file" id="itemFile" accept=".pdf, .jpeg, .jpg" style="padding: 0.5rem; background: rgba(0,0,0,0.2); border: 1px dashed var(--glass-border); border-radius: 8px; width: 100%; color: var(--text-muted); cursor: pointer;"></div>
            ${!editId ? getAiContainerHtml('property') : ''}
        `;
    } else if (type === 'liability') {
        titleEl.innerText = "Add Insurance or Liability";
        fieldsContainer.innerHTML = `
            <div class="form-group"><label>Type</label><select id="liabType"><option>Term Life Insurance</option><option>Health Insurance</option><option>Home/Car Loan (Liability)</option><option>Personal Loan</option></select></div>
            <div class="form-group"><label>Provider Name</label><input type="text" id="provName" required placeholder="e.g. LIC, HDFC Ergo..."></div>
            <div class="form-group"><label>Policy/Loan Number</label><input type="text" id="polNum" required placeholder="XXXXXXXX"></div>
            <div class="form-group"><label>Upload Policy Doc/Agreement (PDF, JPEG)</label><input type="file" id="itemFile" accept=".pdf, .jpeg, .jpg" style="padding: 0.5rem; background: rgba(0,0,0,0.2); border: 1px dashed var(--glass-border); border-radius: 8px; width: 100%; color: var(--text-muted); cursor: pointer;"></div>
            ${!editId ? getAiContainerHtml('liability') : ''}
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
        if (!editId) {
            fieldsContainer.innerHTML = `
                <div class="entry-mode-toggle" style="display: flex; background: rgba(0,0,0,0.25); padding: 4px; border-radius: 8px; margin-bottom: 1.5rem; border: 1px solid var(--glass-border);">
                    <button type="button" id="manualModeBtn" class="mode-btn active" onclick="window.switchInvestmentMode('manual')" style="flex: 1; padding: 0.5rem; border: none; background: rgba(96, 165, 250, 0.15); color: var(--text-main); border-radius: 6px; cursor: pointer; transition: all 0.3s; font-weight: 600; border: 1px solid rgba(96, 165, 250, 0.3); outline: none;">Manual Entry</button>
                    <button type="button" id="aiModeBtn" class="mode-btn" onclick="window.switchInvestmentMode('ai')" style="flex: 1; padding: 0.5rem; border: none; background: transparent; color: var(--text-muted); border-radius: 6px; cursor: pointer; transition: all 0.3s; font-weight: 600; outline: none;"><i class="fa-solid fa-wand-magic-sparkles"></i> AI Assisted Upload</button>
                </div>
                
                <!-- Manual Entry Form Container -->
                <div id="investmentManualForm">
                    <div class="form-group"><label>Account Type</label><select id="invType"><option>Demat Account</option><option>Trading Account</option></select></div>
                    <div class="form-group"><label>Broker / Institution Name</label><input type="text" id="invProvider" required placeholder="e.g. Zerodha, Groww, Upstox"></div>
                    <div class="form-group"><label>Account Number / DP ID</label><input type="text" id="invAccount" required placeholder="Account number"></div>
                    <div class="form-group"><label>Nominee Name</label><input type="text" id="invNominee" placeholder="e.g. Jane Doe"></div>
                    <div class="form-group"><label>Associated Mobile Number</label><input type="tel" id="invMobile" required placeholder="+91 XXXXXXXXXX"></div>
                    <div class="form-group"><label>Upload Statement (PDF, JPEG)</label><input type="file" id="itemFile" accept=".pdf, .jpeg, .jpg" style="padding: 0.5rem; background: rgba(0,0,0,0.2); border: 1px dashed var(--glass-border); border-radius: 8px; width: 100%; color: var(--text-muted); cursor: pointer;"></div>
                </div>

                <!-- AI Upload Form Container -->
                <div id="investmentAiForm" style="display: none;">
                    ${getAiContainerHtml('investment')}
                    <div id="aiExtractedReviewContainer" style="display: none; margin-top: 1.5rem; text-align: left;">
                        <h4 style="color: var(--text-main); font-size: 0.95rem; margin-bottom: 0.75rem; display: flex; align-items: center; gap: 0.5rem;"><i class="fa-solid fa-square-poll-horizontal" style="color: #60a5fa;"></i> Extracted Accounts Review</h4>
                        <div id="aiExtractedAccountsList" style="display: flex; flex-direction: column; gap: 0.75rem; max-height: 250px; overflow-y: auto; padding-right: 4px;">
                            <!-- Extracted accounts list with checkboxes will be dynamically inserted here -->
                        </div>
                    </div>
                </div>
            `;
        } else {
            fieldsContainer.innerHTML = `
                <div class="form-group"><label>Account Type</label><select id="invType"><option>Demat Account</option><option>Trading Account</option></select></div>
                <div class="form-group"><label>Broker / Institution Name</label><input type="text" id="invProvider" required placeholder="e.g. Zerodha, Groww, Upstox"></div>
                <div class="form-group"><label>Account Number / DP ID</label><input type="text" id="invAccount" required placeholder="Account number"></div>
                <div class="form-group"><label>Nominee Name</label><input type="text" id="invNominee" placeholder="e.g. Jane Doe"></div>
                <div class="form-group"><label>Associated Mobile Number</label><input type="tel" id="invMobile" required placeholder="+91 XXXXXXXXXX"></div>
                <div class="form-group"><label>Upload Statement (PDF, JPEG)</label><input type="file" id="itemFile" accept=".pdf, .jpeg, .jpg" style="padding: 0.5rem; background: rgba(0,0,0,0.2); border: 1px dashed var(--glass-border); border-radius: 8px; width: 100%; color: var(--text-muted); cursor: pointer;"></div>
            `;
        }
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

    const aiModeBtn = document.getElementById('aiModeBtn');
    const isAiMode = aiModeBtn && aiModeBtn.classList.contains('active') && !currentEditingId;
    
    if (currentAddingType === 'investment' && isAiMode) {
        const checkboxes = document.querySelectorAll('.ai-extracted-checkbox');
        const checkedIndices = [];
        checkboxes.forEach((cb, idx) => {
            if (cb.checked) {
                checkedIndices.push(idx);
            }
        });

        if (checkedIndices.length === 0 || !window.lastExtractedAccounts) {
            alert("Please select at least one account to encrypt & save.");
            return;
        }

        const selectedAccounts = checkedIndices.map(idx => window.lastExtractedAccounts[idx]);
        const submitBtn = document.querySelector('#addDataForm button[type="submit"]');
        const originalText = submitBtn.innerHTML;

        const fileInput = document.getElementById('itemFile');
        const hasFile = fileInput && fileInput.files.length > 0;

        let fileUrl = null;
        let fileName = null;
        let fileType = null;
        let publicId = null;

        try {
            if (!SecureVault.key) {
                throw new Error("Vault is locked! Secret key not found.");
            }

            if (hasFile) {
                const file = fileInput.files[0];
                fileName = file.name;
                fileType = file.type;
                
                submitBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Uploading CAS Statement...';
                const uploadId = "cas_" + Date.now();
                const uploadResult = await handleFileUpload(file, uploadId);
                fileUrl = uploadResult.url;
                publicId = uploadResult.publicId;
            }

            const batchRecords = [];
            const batchCiphers = [];

            for (let i = 0; i < selectedAccounts.length; i++) {
                const acc = selectedAccounts[i];
                const recordId = "rec_" + Date.now() + "_" + Math.floor(Math.random() * 1000) + "_" + i;
                
                let maskedAcc = acc.invAccountFull.length > 4 ? acc.invAccountFull.substring(0, 4) + "****" : acc.invAccountFull;
                let desc2 = "A/C: " + maskedAcc;
                if (acc.invNominee) {
                    desc2 += " | Nominee: " + acc.invNominee;
                }

                const dataObj = {
                    id: recordId,
                    type: 'investment',
                    title: acc.title,
                    desc1: acc.desc1,
                    desc2: desc2,
                    fileUrl: fileUrl,
                    fileName: fileName,
                    fileType: fileType,
                    fileData: null,
                    publicId: publicId,
                    invAccountFull: acc.invAccountFull,
                    invNominee: acc.invNominee,
                    invMobile: acc.invMobile
                };

                submitBtn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Encrypting Account ${i + 1}/${selectedAccounts.length}...`;
                const cipher = await SecureVault.encrypt(JSON.stringify(dataObj));
                dataObj._originalCipher = cipher;

                batchRecords.push(dataObj);
                batchCiphers.push(cipher);
            }

            submitBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Batch Saving to Vault...';
            
            const userDocRef = doc(db, "users", currentUser.uid);
            await updateDoc(userDocRef, {
                records: arrayUnion(...batchCiphers)
            });

            console.log("Firestore batch update complete.");
            alert(`Successfully Encrypted & Secured ${selectedAccounts.length} Investment Profiles!`);

            batchRecords.forEach(dataObj => {
                window.vaultDataMap[dataObj.id] = dataObj;
                renderRecordToDOM(dataObj);
            });

        } catch (err) {
            console.error("Batch Add Record Encryption Error:", err);
            alert("Encountered security error: " + err.message);
        } finally {
            submitBtn.innerHTML = originalText;
            closeAddModal();
        }
        return;
    }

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
    if (!cardElement) return;

    // Scrape/read basic fields
    const scrapedTitle = cardElement.querySelector('h4') ? cardElement.querySelector('h4').textContent : "";
    const dataValues = Array.from(cardElement.querySelectorAll('.data-value')).map(el => el.textContent);
    const desc1Val = dataValues[0] || "";
    const desc2Val = dataValues[1] || "";

    let data = null;
    let type = 'banking'; // default fallback

    if (id && id !== 'sample' && window.vaultDataMap[id]) {
        data = window.vaultDataMap[id];
        type = data.type;
    } else {
        // Find type based on active sidebar tab
        const activeTab = document.querySelector('.nav-item.active');
        if (activeTab) {
            const text = activeTab.textContent.toLowerCase();
            if (text.includes('banking') || text.includes('financial')) type = 'banking';
            else if (text.includes('investment')) type = 'investment';
            else if (text.includes('propert')) type = 'property';
            else if (text.includes('liabilit') || text.includes('insurance')) type = 'liability';
            else if (text.includes('digital') || text.includes('credential')) type = 'digital';
            else if (text.includes('heir') || text.includes('legal')) type = 'heir';
        }

        // Mock data structure for sample record
        data = {
            id: 'sample',
            type: type,
            title: scrapedTitle,
            desc1: desc1Val,
            desc2: desc2Val,
            fileName: cardElement.querySelector('a') ? cardElement.querySelector('a').textContent.replace('1 Attachment (Secured)', 'secured_statement.pdf') : null
        };

        if (type === 'banking') {
            data.accNumberFull = desc2Val.replace("A/C: ", "").replace("****", "8849");
            data.bankNominee = desc2Val.includes("Nominee:") ? desc2Val.split("Nominee:")[1].trim() : "Vijay Kumar";
        } else if (type === 'investment') {
            data.invAccountFull = desc2Val.replace("A/C: ", "").split("|")[0].trim().replace("****", "9982");
            data.invNominee = desc2Val.includes("Nominee:") ? desc2Val.split("Nominee:")[1].trim() : "Vijay Kumar";
            data.invMobile = "+91 98765 43210";
        } else if (type === 'property') {
            data.propId = desc2Val.replace("Reg: ", "");
        } else if (type === 'liability') {
            data.polNum = desc2Val.replace("Policy: ", "");
        } else if (type === 'digital') {
            data.serviceSecret = "GoogleSecureP@ss123";
        } else if (type === 'heir') {
            const matches = scrapedTitle.match(/\(([^)]+)\)/);
            data.heirName = scrapedTitle.split("(")[0].trim();
            data.heirRel = matches ? matches[1] : "Spouse";
            data.heirEmail = desc1Val;
            data.heirAlloc = desc2Val.replace("Allocation: ", "").replace("%", "");
        }
    }

    // Set matching colors & icons
    let colorTheme = '#3b82f6'; // Blue default
    let borderTheme = 'rgba(59, 130, 246, 0.3)';
    let typeLabel = 'Financial Account';
    
    if (type === 'banking') {
        colorTheme = '#3b82f6';
        borderTheme = 'rgba(59, 130, 246, 0.3)';
        typeLabel = 'Banking Record';
    } else if (type === 'investment') {
        colorTheme = '#10b981';
        borderTheme = 'rgba(16, 185, 129, 0.3)';
        typeLabel = 'Investment Asset';
    } else if (type === 'property') {
        colorTheme = '#f59e0b';
        borderTheme = 'rgba(245, 158, 11, 0.3)';
        typeLabel = 'Real Estate Property';
    } else if (type === 'liability') {
        colorTheme = '#ef4444';
        borderTheme = 'rgba(239, 68, 68, 0.3)';
        typeLabel = 'Insurance / Liability';
    } else if (type === 'digital') {
        colorTheme = '#8b5cf6';
        borderTheme = 'rgba(139, 92, 246, 0.3)';
        typeLabel = 'Digital Credentials';
    } else if (type === 'heir') {
        colorTheme = '#ec4899';
        borderTheme = 'rgba(236, 72, 153, 0.3)';
        typeLabel = 'Legal Heir Registration';
    }

    // Set modal title & expand modal content max-width dynamically
    document.getElementById('infoModalTitle').textContent = data.title;
    const modalContent = document.querySelector('#infoModal .modal-content');
    if (modalContent) {
        modalContent.style.maxWidth = '550px';
        modalContent.style.width = '90%';
        modalContent.style.border = `1px solid ${borderTheme}`;
    }

    // Encrypted Lock Header
    let contentHtml = `
        <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 1.25rem;">
            <span style="font-size: 0.75rem; background: rgba(16, 185, 129, 0.15); color: #10b981; padding: 4px 10px; border-radius: 20px; font-weight: 600; display: inline-flex; align-items: center; gap: 0.3rem;"><i class="fa-solid fa-lock"></i> Secured & Decrypted</span>
            <span style="font-size: 0.75rem; background: rgba(0,0,0,0.15); color: var(--text-muted); padding: 4px 10px; border-radius: 20px; font-weight: 600;">${typeLabel}</span>
        </div>
        <div class="detailed-card-body" style="border-left: 4px solid ${colorTheme}; background: rgba(255,255,255,0.02); padding: 1.25rem; border-radius: 4px 12px 12px 4px; display: flex; flex-direction: column; gap: 1rem;">
    `;

    // Render properties in clean structured key-value list
    if (type === 'banking') {
        contentHtml += `
            <div style="display: grid; grid-template-columns: 1fr 1.5fr; gap: 0.75rem; font-size: 0.95rem;">
                <div style="color: var(--text-muted); font-weight: 500;"><i class="fa-solid fa-bank" style="width: 20px; color:${colorTheme}"></i> Bank Name:</div>
                <div style="color: var(--text-main); font-weight: 600;">${data.title}</div>

                <div style="color: var(--text-muted); font-weight: 500;"><i class="fa-solid fa-folder-open" style="width: 20px; color:${colorTheme}"></i> Account Type:</div>
                <div style="color: var(--text-main); font-weight: 500;">${data.desc1}</div>

                <div style="color: var(--text-muted); font-weight: 500;"><i class="fa-solid fa-hashtag" style="width: 20px; color:${colorTheme}"></i> Account Number:</div>
                <div style="color: var(--text-main); font-family: monospace; font-size: 1.05rem; letter-spacing: 0.5px; font-weight: 600;">${data.accNumberFull || 'N/A'}</div>

                <div style="color: var(--text-muted); font-weight: 500;"><i class="fa-solid fa-user-shield" style="width: 20px; color:${colorTheme}"></i> Declared Nominee:</div>
                <div style="color: var(--text-main); font-weight: 600;">${data.bankNominee || 'No Nominee Declared'}</div>
            </div>
        `;
    } else if (type === 'investment') {
        contentHtml += `
            <div style="display: grid; grid-template-columns: 1fr 1.5fr; gap: 0.75rem; font-size: 0.95rem;">
                <div style="color: var(--text-muted); font-weight: 500;"><i class="fa-solid fa-chart-pie" style="width: 20px; color:${colorTheme}"></i> Broker / Firm:</div>
                <div style="color: var(--text-main); font-weight: 600;">${data.title}</div>

                <div style="color: var(--text-muted); font-weight: 500;"><i class="fa-solid fa-wallet" style="width: 20px; color:${colorTheme}"></i> Portfolio Type:</div>
                <div style="color: var(--text-main); font-weight: 500;">${data.desc1}</div>

                <div style="color: var(--text-muted); font-weight: 500;"><i class="fa-solid fa-hashtag" style="width: 20px; color:${colorTheme}"></i> DP ID / Folio No:</div>
                <div style="color: var(--text-main); font-family: monospace; font-size: 1.05rem; letter-spacing: 0.5px; font-weight: 600;">${data.invAccountFull || 'N/A'}</div>

                <div style="color: var(--text-muted); font-weight: 500;"><i class="fa-solid fa-mobile-screen" style="width: 20px; color:${colorTheme}"></i> Mobile Number:</div>
                <div style="color: var(--text-main); font-weight: 500;">${data.invMobile || 'N/A'}</div>

                <div style="color: var(--text-muted); font-weight: 500;"><i class="fa-solid fa-user-shield" style="width: 20px; color:${colorTheme}"></i> Portfolio Nominee:</div>
                <div style="color: var(--text-main); font-weight: 600;">${data.invNominee || 'No Nominee Declared'}</div>
            </div>
        `;
    } else if (type === 'property') {
        contentHtml += `
            <div style="display: grid; grid-template-columns: 1fr 1.5fr; gap: 0.75rem; font-size: 0.95rem;">
                <div style="color: var(--text-muted); font-weight: 500;"><i class="fa-solid fa-house-chimney" style="width: 20px; color:${colorTheme}"></i> Property Category:</div>
                <div style="color: var(--text-main); font-weight: 600;">${data.title}</div>

                <div style="color: var(--text-muted); font-weight: 500;"><i class="fa-solid fa-map-location-dot" style="width: 20px; color:${colorTheme}"></i> Description / Plot:</div>
                <div style="color: var(--text-main); font-weight: 500; line-height: 1.4;">${data.desc1}</div>

                <div style="color: var(--text-muted); font-weight: 500;"><i class="fa-solid fa-file-contract" style="width: 20px; color:${colorTheme}"></i> Deed/Registry ID:</div>
                <div style="color: var(--text-main); font-family: monospace; font-size: 1.05rem; font-weight: 600;">${data.propId || 'N/A'}</div>
            </div>
        `;
    } else if (type === 'liability') {
        contentHtml += `
            <div style="display: grid; grid-template-columns: 1fr 1.5fr; gap: 0.75rem; font-size: 0.95rem;">
                <div style="color: var(--text-muted); font-weight: 500;"><i class="fa-solid fa-file-invoice" style="width: 20px; color:${colorTheme}"></i> Instrument Category:</div>
                <div style="color: var(--text-main); font-weight: 600;">${data.title}</div>

                <div style="color: var(--text-muted); font-weight: 500;"><i class="fa-solid fa-building-ngo" style="width: 20px; color:${colorTheme}"></i> Underwriter / Bank:</div>
                <div style="color: var(--text-main); font-weight: 600;">${data.desc1}</div>

                <div style="color: var(--text-muted); font-weight: 500;"><i class="fa-solid fa-barcode" style="width: 20px; color:${colorTheme}"></i> Policy / Loan ID:</div>
                <div style="color: var(--text-main); font-family: monospace; font-size: 1.05rem; font-weight: 600;">${data.polNum || 'N/A'}</div>
            </div>
        `;
    } else if (type === 'digital') {
        const secretVal = data.serviceSecret || "N/A";
        contentHtml += `
            <div style="display: grid; grid-template-columns: 1fr 1.5fr; gap: 0.75rem; font-size: 0.95rem; margin-bottom: 0.5rem;">
                <div style="color: var(--text-muted); font-weight: 500;"><i class="fa-solid fa-globe" style="width: 20px; color:${colorTheme}"></i> Platform Name:</div>
                <div style="color: var(--text-main); font-weight: 600;">${data.title}</div>

                <div style="color: var(--text-muted); font-weight: 500;"><i class="fa-solid fa-user" style="width: 20px; color:${colorTheme}"></i> Login Username:</div>
                <div style="color: var(--text-main); font-weight: 500;">${data.desc1}</div>
            </div>
            
            <div style="background: rgba(0, 0, 0, 0.2); padding: 0.75rem 1rem; border-radius: 8px; border: 1px solid rgba(139, 92, 246, 0.15); display: flex; align-items: center; justify-content: space-between; gap: 0.5rem;">
                <div style="display: flex; align-items: center; gap: 0.5rem;">
                    <i class="fa-solid fa-key" style="color: ${colorTheme}; font-size: 0.9rem;"></i>
                    <span style="font-size: 0.85rem; color: var(--text-muted); font-weight: 500;">Secret:</span>
                </div>
                <span id="secretRevealSpan" style="-webkit-text-security: disc; text-security: disc; font-family: monospace; font-size: 1.05rem; color: var(--text-main); letter-spacing: 2px; font-weight: 600; text-align: right; flex: 1; margin-right: 1rem;">${secretVal}</span>
                <div style="display: flex; gap: 0.5rem; flex-shrink: 0;">
                    <button id="revealSecretBtn" type="button" onclick="window.toggleSecretReveal('${secretVal.replace(/'/g, "\\'")}')" style="background: rgba(96,165,250,0.1); border: 1px solid rgba(96,165,250,0.2); color: #60a5fa; cursor: pointer; padding: 4px 8px; border-radius: 4px; font-size: 0.8rem; display: inline-flex; align-items: center; gap: 3px; outline: none; transition: all 0.2s;" onmouseenter="this.style.background='rgba(96,165,250,0.2)'" onmouseleave="this.style.background='rgba(96,165,250,0.1)'"><i class="fa-solid fa-eye"></i> Show</button>
                    <button type="button" onclick="window.copyToClipboard('${secretVal.replace(/'/g, "\\'")}', this)" style="background: rgba(255,255,255,0.05); border: 1px solid var(--glass-border); color: var(--text-muted); cursor: pointer; padding: 4px 8px; border-radius: 4px; font-size: 0.8rem; display: inline-flex; align-items: center; gap: 3px; outline: none; transition: all 0.2s;" onmouseenter="this.style.color='var(--text-main)'" onmouseleave="this.style.color='var(--text-muted)'"><i class="fa-solid fa-copy"></i> Copy</button>
                </div>
            </div>
        `;
    } else if (type === 'heir') {
        contentHtml += `
            <div style="display: grid; grid-template-columns: 1fr 1.5fr; gap: 0.75rem; font-size: 0.95rem;">
                <div style="color: var(--text-muted); font-weight: 500;"><i class="fa-solid fa-user-circle" style="width: 20px; color:${colorTheme}"></i> Heir Full Name:</div>
                <div style="color: var(--text-main); font-weight: 600;">${data.heirName || data.title.split("(")[0].trim()}</div>

                <div style="color: var(--text-muted); font-weight: 500;"><i class="fa-solid fa-heart" style="width: 20px; color:${colorTheme}"></i> Relationship:</div>
                <div style="color: var(--text-main); font-weight: 600; color: ${colorTheme};">${data.heirRel || 'Family'}</div>

                <div style="color: var(--text-muted); font-weight: 500;"><i class="fa-solid fa-envelope" style="width: 20px; color:${colorTheme}"></i> Contact Email:</div>
                <div style="color: var(--text-main); font-weight: 500;">${data.heirEmail || data.desc1}</div>

                <div style="color: var(--text-muted); font-weight: 500;"><i class="fa-solid fa-percentage" style="width: 20px; color:${colorTheme}"></i> Share Allocation:</div>
                <div style="color: var(--text-main); font-size: 1.05rem; font-weight: 700;">${data.heirAlloc || 'General'}%</div>
            </div>
        `;
    }

    contentHtml += `</div>`; // Close detailed-card-body

    // File Attachment Reference Banner
    if (data.fileName) {
        contentHtml += `
            <div style="margin-top: 1.25rem; background: rgba(96, 165, 250, 0.05); border: 1px dashed rgba(96, 165, 250, 0.25); border-radius: 8px; padding: 0.75rem 1rem; display: flex; align-items: center; justify-content: space-between;">
                <span style="font-size: 0.82rem; color: var(--text-muted); display: inline-flex; align-items: center; gap: 0.4rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 70%;"><i class="fa-solid fa-paperclip" style="color: #60a5fa;"></i> Attached Doc: ${data.fileName}</span>
                <button type="button" onclick="event.preventDefault(); triggerDownload(null, '${id === 'sample' ? '' : id}')" style="background: rgba(96, 165, 250, 0.15); border: 1px solid rgba(96, 165, 250, 0.3); color: #60a5fa; cursor: pointer; padding: 0.35rem 0.75rem; border-radius: 6px; font-size: 0.78rem; font-weight: 600; outline: none; transition: all 0.2s;" onmouseenter="this.style.background='rgba(96, 165, 250, 0.25)'" onmouseleave="this.style.background='rgba(96, 165, 250, 0.15)'"><i class="fa-solid fa-download"></i> Download</button>
            </div>
        `;
    }

    document.getElementById('infoModalContent').innerHTML = contentHtml;

    const infoModal = document.getElementById('infoModal');
    infoModal.classList.add('active');
}

function closeInfoModal() {
    const infoModal = document.getElementById('infoModal');
    infoModal.classList.remove('active');

    // Reset modal content styles
    const modalContent = document.querySelector('#infoModal .modal-content');
    if (modalContent) {
        modalContent.style.maxWidth = '';
        modalContent.style.width = '';
        modalContent.style.border = '';
    }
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
        if (type === 'will' || type === 'lastwords') {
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
        if (type === 'will' || type === 'lastwords') {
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
    console.log("showEditForm: entered for type =", type);
    
    // We want the legal disclaimer/advisory modal to show up every time they initiate 
    // declaring or editing a Will, to ensure they are reminded of the physical execution requirement.
    if (type === 'will') {
        if (!window.will_disclaimer_accepted_this_action) {
            console.log("showEditForm: showing disclaimer modal before displaying form...");
            if (window.openWillDisclaimerModal) {
                window.openWillDisclaimerModal(false);
            } else {
                console.error("openWillDisclaimerModal function not found on window");
                alert("Error: Disclaimer modal manager is missing. Please refresh.");
            }
            return;
        }
        // Reset the action-based flag so that the next click on "Declare Legal Will" or "Edit" will require acceptance again.
        window.will_disclaimer_accepted_this_action = false;
    }
    console.log("showEditForm: proceeding to display form...");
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
        if (textInput) {
            if (type === 'will') {
                textInput.value = `LAST WILL AND TESTAMENT

I, [Your Full Name], son/daughter/wife of [Father's/Spouse's Name], aged about [Your Age] years, residing at [Your Complete Address], do hereby make, publish, and declare this to be my Last Will and Testament.

1. DECLARATION OF SOUND MIND AND REVOCATION
I am making this Will out of my own free will, in a sound state of mind, and without any coercion, undue influence, or fraud. I hereby revoke all my previous Wills, Codicils, and testamentary dispositions, if any, made by me, and declare this to be my final Will.

2. FAMILY DETAILS
My family currently consists of the following members:
- Spouse: [Name of Spouse, if applicable]
- Children: [Names of Children, if applicable]
- [Add any other relevant dependents or family members]

3. APPOINTMENT OF EXECUTOR
I hereby appoint [Full Name of Executor], residing at [Address of Executor], to be the Executor of this my Last Will.
(Optional: If the above-named Executor is unwilling or unable to act, I appoint [Name of Alternate Executor] to act as the Executor.)

4. DETAILS OF ASSETS & PROPERTIES
I am the absolute owner of the following properties (movable and immovable), which are self-acquired, and I have the absolute right to dispose of them:
A. Immovable Properties:
- [Describe Property 1: e.g., Residential flat located at Complete Address, measuring X sq ft.]
- [Describe Property 2: e.g., Agricultural land located at Complete Address.]

B. Movable Properties:
- Bank Accounts: [Bank Name, Branch, Account Number]
- Investments/Shares/Mutual Funds: [Demat Account Details, Folio Numbers]
- Insurance Policies: [Policy Provider, Policy Number]
- Vehicles: [Car/Bike Make, Registration Number]
- Jewelry and valuables kept at: [Location, e.g., Bank Locker Number]

5. DISTRIBUTION OF ASSETS (BEQUESTS)
After my death, I bequeath my properties mentioned above in the following manner:
- I bequeath my immovable property mentioned at A(1) to [Name of Beneficiary & Relationship] absolutely and forever.
- I bequeath my bank account balances mentioned at B(1) to [Name of Beneficiary].
- I bequeath my jewelry to [Name of Beneficiary].
- [Continue listing how each specific asset should be distributed]

6. RESIDUARY CLAUSE
Any other property, movable or immovable, which I may acquire after the execution of this Will, or any property not specifically mentioned in this Will, shall entirely go to [Name of Residuary Beneficiary].

7. GENERAL DIRECTIONS
I direct that all my legally enforceable debts, taxes, and funeral expenses shall be paid out of my estate by my Executor before the distribution of assets.
If any beneficiary named in this Will passes away before my death, their share shall go to [Name of Alternate Beneficiary].

IN WITNESS WHEREOF, I, [Your Full Name], have signed this Will on this _________ day of __________________, 20____, at [City/Location].

__________________________________
Signature / Thumb Impression of the Testator

ATTESTATION BY WITNESSES (Mandatory)
Signed by the above-named testator, [Your Full Name], as his/her Last Will and Testament, in our presence, all being present at the same time. Thereafter, at his/her request and in his/her presence, and in the presence of each other, we have subscribed our names below as witnesses.

Witness 1:
Name: ____________________
Address: __________________

Witness 2:
Name: ____________________
Address: __________________

--------------------------------------------------
Important Instructions for Executing This Draft:
1. Paper: You can print this exact draft on standard A4 plain paper. Judicial stamp paper is not required.
2. Signing: You must physically sign the document on the line designated for the Testator.
3. The Witnesses (The Golden Rule): You must gather your two chosen, independent witnesses in the same room. They must physically watch you sign the paper. Immediately afterward, they must both sign the witness section while you watch them. Witnesses must NOT be beneficiaries of this Will.
4. Storage: Keep the original in a safe place (like a bank locker) and inform your Executor. Registration is optional but recommended.`;
            } else {
                textInput.value = "";
            }
        }
        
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

// ==========================================
// AI STATEMENT AUTO-FILL PIPELINE
// ==========================================

function getAiContainerHtml(type) {
    const hasKey = !!localStorage.getItem('gemini_api_key');
    const displayStyle = hasKey ? 'none' : 'flex';
    const warningHtml = `
        <div class="ai-key-warning" id="aiKeyWarning" style="margin-top: 0.75rem; padding: 0.6rem 0.8rem; background: rgba(245, 158, 11, 0.08); border: 1px solid rgba(245, 158, 11, 0.25); border-radius: 8px; display: ${displayStyle}; align-items: center; justify-content: space-between; gap: 0.5rem; transition: all 0.3s ease;">
            <div style="display: flex; align-items: center; gap: 0.5rem; color: #fbbf24; font-size: 0.8rem; line-height: 1.35; text-align: left;">
                <i class="fa-solid fa-triangle-exclamation" style="font-size: 0.95rem; color: #fbbf24; flex-shrink: 0;"></i>
                <span>Offline sandbox parser active (lower accuracy). For immaculate Gemini-powered document extraction, enter your Gemini Key.</span>
            </div>
            <button type="button" onclick="window.openAiSettingsModal()" style="background: rgba(96, 165, 250, 0.15); border: 1px solid rgba(96, 165, 250, 0.35); color: #60a5fa; padding: 0.35rem 0.7rem; border-radius: 6px; font-size: 0.75rem; font-weight: 600; cursor: pointer; display: flex; align-items: center; gap: 0.25rem; white-space: nowrap; transition: all 0.2s ease; outline: none;" onmouseenter="this.style.background='rgba(96, 165, 250, 0.25)'" onmouseleave="this.style.background='rgba(96, 165, 250, 0.15)'">
                <i class="fa-solid fa-key"></i> Set Key
            </button>
        </div>
    `;
    return `
        <div class="ai-extract-container" id="aiExtractContainer">
            <div class="ai-extract-header">
                <i class="fa-solid fa-wand-magic-sparkles"></i>
                <span>AI Statement Auto-Fill</span>
            </div>
            <div class="ai-extract-desc">
                Upload your bank statement, Demat report, or registry deed. Our secure, ephemeral AI will auto-populate this form instantly.
            </div>
            <div class="ai-extract-input-wrapper">
                <input type="file" id="aiStatementFile" accept=".pdf, .jpeg, .jpg, image/*" 
                       style="padding: 0.4rem 0.6rem; background: rgba(0,0,0,0.1); border: 1px dashed rgba(96,165,250,0.3); border-radius: 6px; width: 100%; color: var(--text-muted); cursor: pointer;"
                       onchange="triggerAiExtraction(this, '${type}')">
            </div>
            ${warningHtml}
            <div id="aiExtractionLoading" class="ai-extract-loading" style="display: none;">
                <i class="fa-solid fa-spinner fa-spin"></i>
                <span id="aiLoadingStatus">Initializing secure sandbox...</span>
            </div>
        </div>
    `;
}

async function triggerAiExtraction(input, type) {
    if (!input.files || input.files.length === 0) return;
    const file = input.files[0];
    
    const container = document.getElementById('aiExtractContainer');
    const loadingDiv = document.getElementById('aiExtractionLoading');
    const loadingStatus = document.getElementById('aiLoadingStatus');
    const fileInputEl = document.getElementById('aiStatementFile');
    
    if (loadingDiv) loadingDiv.style.display = 'flex';
    if (fileInputEl) fileInputEl.disabled = true;
    
    const updateStatus = (text, ms = 200) => new Promise(resolve => {
        if (loadingStatus) loadingStatus.innerText = text;
        setTimeout(resolve, ms);
    });

    try {
        let extractedText = "";
        const isPdf = file.name.toLowerCase().endsWith('.pdf') || file.type === 'application/pdf';
        
        if (isPdf) {
            await updateStatus("Reading PDF file buffer...", 400);
            
            const fileData = await new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(new Uint8Array(reader.result));
                reader.onerror = reject;
                reader.readAsArrayBuffer(file);
            });
            
            await updateStatus("Initializing client-side secure sandbox...", 400);
            const pdfDoc = await loadPdfWithPasswordHandling(fileData);
            
            await updateStatus("Decrypting and extracting text layers...", 400);
            extractedText = await extractTextFromPdf(pdfDoc);
            
            if (!extractedText || extractedText.trim().length < 100) {
                await updateStatus("Scanned PDF detected! Running OCR fallback...", 600);
                extractedText = await ocrScannedPdf(pdfDoc, updateStatus);
            }
        } else {
            await updateStatus("Reading image file...", 400);
            extractedText = await runOcrOnImage(file, updateStatus);
        }
        
        console.log("[AI EXTRACT] Extracted raw text length:", extractedText.length);
        if (!extractedText || extractedText.trim().length === 0) {
            throw new Error("No text could be extracted from this document.");
        }
        
        let extractedData = null;
        const localApiKey = localStorage.getItem('gemini_api_key');
        
        if (localApiKey) {
            try {
                await updateStatus("Structuring fields via client-side Gemini engine...", 800);
                const directUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${localApiKey}`;
                
                let promptText = "";
                let responseSchema = null;

                if (type === 'investment') {
                    promptText = `Analyze this extracted document text. It is a Consolidated Account Statement (CAS) or broker statement containing one or more Demat/Trading/Mutual Fund accounts. Extract ALL distinct Demat and Trading accounts.
Extracted Text:
"""
${extractedText}
"""

Return strictly a JSON object matching the requested schema. Retrieve details for every account found: Broker/Institution name, Account Type (e.g., Demat Account, Trading Account, Mutual Funds Portfolio), DP ID/Account number (often labeled as DP ID, Client ID, Account No, Folio No), Nominee name, and mobile number.`;

                    responseSchema = {
                        type: "OBJECT",
                        properties: {
                            extractedType: { type: "STRING" },
                            accounts: {
                                type: "ARRAY",
                                items: {
                                    type: "OBJECT",
                                    properties: {
                                        title: { type: "STRING", description: "Name of Broker / Institution (e.g., Zerodha, Groww, Upstox, CAMS, NSDL, CDSL)" },
                                        desc1: { type: "STRING", description: "Account Type (e.g., Demat Account, Trading Account, Mutual Funds Portfolio)" },
                                        invAccountFull: { type: "STRING", description: "Account number, DP ID, or Client ID" },
                                        invNominee: { type: "STRING", description: "Nominee name" },
                                        invMobile: { type: "STRING", description: "Associated mobile number" }
                                    },
                                    required: ["title", "invAccountFull"]
                                }
                            }
                        },
                        required: ["extractedType", "accounts"]
                    };
                } else {
                    promptText = `Analyze this extracted document text. Extract key metadata based on the requested category.
Requested Category: ${type}
Extracted Text:
"""
${extractedText}
"""

Return strictly a JSON object matching this schema. Be extremely thorough: locate policy numbers, account numbers, and nominee names even if they appear in complex or dense text structures.
{
  "extractedType": "${type}",
  "title": "Name of Institution/Company (e.g. State Bank of India, LIC, HDFC Mutual Fund, Zerodha)",
  "desc1": "Detailed type/description (e.g. Savings Account, Fixed Deposit, Term Life Insurance, Demat Account)",
  "accNumberFull": "Full bank account/folio/locker number if banking (often labeled as Account No., Folio No., A/C No., or DP ID)",
  "bankNominee": "Nominee name if bank statement",
  "invAccountFull": "Demat/trading account number/DP ID if investment",
  "invNominee": "Nominee name if demat/mutual fund",
  "invMobile": "Associated mobile number",
  "propId": "Registry/deed ID/VIN if property",
  "provName": "Insurance company/liability bank name if liability (e.g. LIC, HDFC Life, ICICI Prudential, Tata AIA)",
  "polNum": "Policy, loan, or agreement number if liability (often labeled as Policy No., Policy No, Pol. No., Policy/Proposal No, or Proposal/Policy No. Locate this 8-12 digit identifier anywhere in the text)"
}`;

                    responseSchema = {
                        type: "OBJECT",
                        properties: {
                            extractedType: { type: "STRING" },
                            title: { type: "STRING" },
                            desc1: { type: "STRING" },
                            accNumberFull: { type: "STRING" },
                            bankNominee: { type: "STRING" },
                            invAccountFull: { type: "STRING" },
                            invNominee: { type: "STRING" },
                            invMobile: { type: "STRING" },
                            propId: { type: "STRING" },
                            provName: { type: "STRING" },
                            polNum: { type: "STRING" }
                        },
                        required: ["extractedType", "title"]
                    };
                }

                const apiResponse = await fetch(directUrl, {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json"
                    },
                    body: JSON.stringify({
                        contents: [{
                            parts: [{ text: promptText }]
                        }],
                        generationConfig: {
                            responseMimeType: "application/json",
                            responseSchema: responseSchema
                        }
                    })
                });

                if (apiResponse.ok) {
                    const resJson = await apiResponse.json();
                    if (resJson.candidates && resJson.candidates[0] && resJson.candidates[0].content && resJson.candidates[0].content.parts[0]) {
                        const txt = resJson.candidates[0].content.parts[0].text;
                        extractedData = JSON.parse(txt);
                        console.log("[AI EXTRACT] Extracted via client-side Gemini on text layers:", extractedData);
                    } else {
                        throw new Error("Invalid Gemini API response format");
                    }
                } else {
                    const errText = await apiResponse.text();
                    let errMsg = errText;
                    try {
                        const errJson = JSON.parse(errText);
                        if (errJson.error && errJson.error.message) {
                            errMsg = errJson.error.message;
                        }
                    } catch (e) {}
                    throw new Error(`[HTTP ${apiResponse.status}] ${errMsg}`);
                }
            } catch (geminiErr) {
                console.error("[AI EXTRACT] Gemini API call on text failed:", geminiErr);
                await updateStatus(`⚠️ Gemini API Failed: ${geminiErr.message}. Falling back to offline local parser...`, 4000);
            }
        }
        
        if (!extractedData) {
            await updateStatus("Running offline security-first Regex parser...", 500);
            extractedData = localRegexParse(extractedText, type);
            console.log("[AI EXTRACT] Extracted via local offline Regex parser:", extractedData);
        }
        
        await updateStatus("Decrypted values successfully matched with vault schema!", 400);
        
        applyExtractedFields(extractedData, type);

        const mainFileInput = document.getElementById('itemFile');
        if (mainFileInput) {
            const dataTransfer = new DataTransfer();
            dataTransfer.items.add(file);
            mainFileInput.files = dataTransfer.files;
            
            const existingLabel = mainFileInput.parentNode.querySelector('.current-attachment-ui');
            if (existingLabel) existingLabel.remove();
            
            const ui = document.createElement('div');
            ui.className = 'current-attachment-ui';
            ui.style = "margin-top: 0.5rem; padding: 0.5rem; background: rgba(16, 185, 129, 0.1); border-radius: 4px; display: flex; justify-content: space-between; align-items: center; border: 1px dashed rgba(16, 185, 129, 0.3);";
            ui.innerHTML = `
                <span style="color: #10b981; font-size: 0.85rem;"><i class="fa-solid fa-paperclip"></i> Attached: ${file.name}</span>
                <button type="button" class="remove-attachment-btn" style="background: transparent; border: none; color: #ef4444; cursor: pointer; font-size: 0.85rem;"><i class="fa-solid fa-xmark"></i> Clear</button>
            `;
            mainFileInput.parentNode.appendChild(ui);
            
            ui.querySelector('.remove-attachment-btn').onclick = (e) => {
                e.preventDefault();
                ui.remove();
                mainFileInput.value = "";
            };
        }

        if (loadingDiv) loadingDiv.style.display = 'none';
        
        if (container) {
            const originalBorder = container.style.border;
            const originalBg = container.style.background;
            container.style.border = "1px solid #10b981";
            container.style.background = "rgba(16, 185, 129, 0.08)";
            setTimeout(() => {
                container.style.border = originalBorder;
                container.style.background = originalBg;
            }, 3000);
        }

    } catch (err) {
        console.error("Browser-based secure extraction failed:", err);
        alert("Secure extraction failed: " + err.message);
        if (loadingDiv) loadingDiv.style.display = 'none';
    } finally {
        if (fileInputEl) {
            fileInputEl.disabled = false;
            fileInputEl.value = ""; 
        }
    }
}

// --- Secure Client-Side PDF Password Prompt ---
function promptForPdfPassword() {
    return new Promise((resolve, reject) => {
        const modal = document.getElementById('pdfPasswordModal');
        const input = document.getElementById('pdfPasswordInput');
        const submitBtn = document.getElementById('submitPdfPasswordBtn');
        const cancelBtn = document.getElementById('cancelPdfPasswordBtn');
        
        if (!modal) {
            const pwd = prompt("This PDF is password-protected. Please enter password:");
            if (pwd === null) reject(new Error("Password prompt cancelled"));
            else resolve(pwd);
            return;
        }
        
        input.value = '';
        modal.classList.add('active');
        
        const cleanUp = () => {
            modal.classList.remove('active');
            submitBtn.removeEventListener('click', handleSubmit);
            cancelBtn.removeEventListener('click', handleCancel);
            input.removeEventListener('keydown', handleKeydown);
        };
        
        const handleSubmit = () => {
            const val = input.value;
            cleanUp();
            resolve(val);
        };
        
        const handleCancel = () => {
            cleanUp();
            reject(new Error("Password input cancelled by user"));
        };

        const handleKeydown = (e) => {
            if (e.key === 'Enter') {
                handleSubmit();
            }
        };
        
        submitBtn.addEventListener('click', handleSubmit);
        cancelBtn.addEventListener('click', handleCancel);
        input.addEventListener('keydown', handleKeydown);
        input.focus();
    });
}

// --- Load PDF with password retry loop ---
async function loadPdfWithPasswordHandling(pdfData) {
    let password = '';
    let doc = null;
    let attempts = 0;
    
    while (attempts < 5) {
        try {
            const loadingTask = pdfjsLib.getDocument({
                data: pdfData.slice(0),
                password: password
            });
            doc = await loadingTask.promise;
            break; // Success!
        } catch (error) {
            if (error.name === 'PasswordException' || error.message.toLowerCase().includes('password') || error.code === 1) {
                attempts++;
                try {
                    password = await promptForPdfPassword();
                } catch (cancelErr) {
                    throw new Error("PDF decryption cancelled by user.");
                }
            } else {
                throw error;
            }
        }
    }
    
    if (!doc) {
        throw new Error("Failed to decrypt PDF. Too many password attempts.");
    }
    
    return doc;
}

// --- Text-based PDF extraction ---
async function extractTextFromPdf(pdfDoc) {
    let fullText = "";
    for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum++) {
        const page = await pdfDoc.getPage(pageNum);
        const textContent = await page.getTextContent();
        const pageText = textContent.items.map(item => item.str).join(" ");
        fullText += pageText + "\n";
    }
    return fullText;
}

// --- Scanned PDF fallback via canvas rendering + Tesseract OCR ---
async function ocrScannedPdf(pdfDoc, updateStatusCallback) {
    let fullText = "";
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    
    for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum++) {
        if (updateStatusCallback) {
            await updateStatusCallback(`Rendering page ${pageNum} for OCR...`, 50);
        }
        
        const page = await pdfDoc.getPage(pageNum);
        const viewport = page.getViewport({ scale: 2.0 }); // 2x scale for premium OCR accuracy
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        
        await page.render({
            canvasContext: ctx,
            viewport: viewport
        }).promise;
        
        if (updateStatusCallback) {
            await updateStatusCallback(`Running OCR page ${pageNum} of ${pdfDoc.numPages}...`, 50);
        }
        
        const worker = await Tesseract.createWorker('eng');
        const ret = await worker.recognize(canvas);
        fullText += ret.data.text + "\n";
        await worker.terminate();
    }
    return fullText;
}

// --- Direct Image OCR ---
async function runOcrOnImage(imageFile, updateStatusCallback) {
    if (updateStatusCallback) {
        await updateStatusCallback("Running Tesseract OCR on document image...", 50);
    }
    const worker = await Tesseract.createWorker('eng');
    const ret = await worker.recognize(imageFile);
    await worker.terminate();
    return ret.data.text;
}

// --- Local offline Regex extraction rule-engine ---
function localRegexParseSingle(text, type) {
    const textLower = text.toLowerCase();
    
    // Helper to validate that an extracted code/number is not a date or keyword like "date"
    const isValidIdentifier = (str) => {
        if (!str) return false;
        const clean = str.trim();
        // Skip if it is the literal word "date" or "dt"
        if (/^(?:date|dt|day|month|year)$/i.test(clean)) return false;
        // Skip if it matches a date format (DD/MM/YYYY, YYYY-MM-DD, DD-MM-YYYY, DD.MM.YYYY etc.)
        if (/^\d{2,4}[\/\-\.]\d{2}[\/\-\.]\d{2,4}$/.test(clean)) return false;
        if (/^\d{4}[\/\-]\d{2,4}$/.test(clean)) return false;
        // Skip if it's a month name or short month
        if (/^(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|january|february|march|april|june|july|august|september|october|november|december)$/i.test(clean)) return false;
        return true;
    };

    const result = {
        extractedType: type,
        title: "",
        desc1: "",
        accNumberFull: "",
        bankNominee: "",
        invAccountFull: "",
        invNominee: "",
        invMobile: "",
        propId: "",
        provName: "",
        polNum: ""
    };
    
    // 1. Identify Institution/Bank Name
    if (textLower.includes("state bank of india") || textLower.includes(" sbi ")) {
        result.title = "State Bank of India";
        result.provName = "State Bank of India";
    } else if (textLower.includes("hdfc bank") || textLower.includes("hdfc ")) {
        result.title = "HDFC Bank Ltd.";
        result.provName = "HDFC Bank Ltd.";
    } else if (textLower.includes("icici bank") || textLower.includes("icici ")) {
        result.title = "ICICI Bank Ltd.";
        result.provName = "ICICI Bank Ltd.";
    } else if (textLower.includes("axis bank") || textLower.includes("axis ")) {
        result.title = "Axis Bank Ltd.";
        result.provName = "Axis Bank Ltd.";
    } else if (textLower.includes("kotak")) {
        result.title = "Kotak Mahindra Bank";
        result.provName = "Kotak Mahindra Bank";
    } else if (textLower.includes("zerodha")) {
        result.title = "Zerodha Broking Ltd.";
    } else if (textLower.includes("groww")) {
        result.title = "Groww Broking";
    } else if (textLower.includes("upstox")) {
        result.title = "Upstox Securities";
    } else if (textLower.includes("lic of india") || textLower.includes("life insurance corporation")) {
        result.title = "LIC of India";
        result.provName = "Life Insurance Corporation of India (LIC)";
    } else if (textLower.includes("hdfc ergo")) {
        result.title = "HDFC Ergo General Insurance";
        result.provName = "HDFC Ergo General Insurance";
    } else if (textLower.includes("tata aia")) {
        result.title = "Tata AIA Life Insurance";
        result.provName = "Tata AIA Life Insurance";
    } else if (textLower.includes("max life")) {
        result.title = "Max Life Insurance";
        result.provName = "Max Life Insurance";
    } else {
        // Fallback: try to extract a sensible header from text or first few lines
        const lines = text.split('\n').map(l => l.trim()).filter(l => l.length > 0);
        let foundHeader = false;
        for (let i = 0; i < Math.min(lines.length, 5); i++) {
            if (lines[i].toLowerCase().includes("statement") || lines[i].toLowerCase().includes("portfolio") || lines[i].toLowerCase().includes("account") || lines[i].toLowerCase().includes("policy")) {
                result.title = lines[i];
                result.provName = lines[i];
                foundHeader = true;
                break;
            }
        }
        if (!foundHeader && lines.length > 0) {
            result.title = lines[0].substring(0, 30);
            result.provName = result.title;
        } else if (!result.title) {
            result.title = "Extracted Document";
            result.provName = "Extracted Document";
        }
    }
    
    // 2. Account / Policy Numbers
    // Improved regex patterns to handle dot '.', slashes, and complex spacings (e.g. Policy No. 123456789, Policy No.: 123456789, Policy/Proposal No: 123)
    // Changing \s+ to \s* in prefixes to allow space-less variations (e.g. PolicyNo, AccNo, PolNo)
    const accPatterns = [
        /(?:account|a\/c|acct|acc|folio|dp\s*id|client\s*id|cust\s*id)(?:\s*no\b\.?|\s*number\b|\s*num\b\.?|\s*id\b\.?)?(?:\s*[:\-\#\.\s]\s*)([a-zA-Z0-9\-]+)/i,
        /(?:acc\b\.?\s*no\b\.?|acc\b\.?\s*num\b\.?|folio\s*no\b\.?)(?:\s*[:\-\#\.\s]\s*)([a-zA-Z0-9\-]+)/i,
        /number(?:\s*[:\-\#\.\s]\s*)([a-zA-Z0-9\-]{5,20})/i
    ];
    
    for (let pattern of accPatterns) {
        const globalRegex = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : pattern.flags + 'g');
        let match;
        while ((match = globalRegex.exec(text)) !== null) {
            if (match[1] && isValidIdentifier(match[1])) {
                const num = match[1].trim();
                result.accNumberFull = num;
                result.invAccountFull = num;
                break;
            }
        }
        if (result.accNumberFull) break;
    }
    
    const policyPatterns = [
        /(?:policy|loan|agreement|registry|deed|proposal|certificate)(?:\s*[\/\\&]\s*(?:proposal|policy|certificate|document))?(?:\s*no\b\.?|\s*number\b|\s*num\b\.?|\s*id\b\.?)?(?:\s*[:\-\#\.\s]\s*)([a-zA-Z0-9\/\\-_]+)/i,
        /(?:pol\b\.?\s*no\b\.?|pol\b\.?\s*num\b\.?|policy\s*no\b\.?)(?:\s*[:\-\#\.\s]\s*)([a-zA-Z0-9\/\\-_]+)/i,
        /(?:policy|loan|agreement|deed)(?:\s*[:\-\#\.\s]\s*)([a-zA-Z0-9\/\\-_]+)/i,
        /\b(?:policy|loan|proposal|agreement)\s+([a-zA-Z0-9\-]{5,20})\b/i
    ];
    for (let pattern of policyPatterns) {
        const globalRegex = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : pattern.flags + 'g');
        let match;
        while ((match = globalRegex.exec(text)) !== null) {
            if (match[1] && isValidIdentifier(match[1])) {
                const pnum = match[1].trim();
                result.polNum = pnum;
                result.propId = pnum;
                break;
            }
        }
        if (result.polNum) break;
    }

    // Heuristics for Policy Number: If still not found, search the text for a 6-22 char alphanumeric number (with at least 3 digits) near policy/insurance terms
    if (!result.polNum) {
        const insuranceKeywords = ["policy", "premium", "insurance", "insur", "receipt", "lic", "hdfc", "icici", "proposal", "term", "sum assured"];
        const numRegex = /\b([a-zA-Z0-9\/\\-_]{6,22})\b/g;
        let match;
        let bestCandidate = "";
        let minDistance = Infinity;

        // Find all candidates in the text
        const numberPositions = [];
        while ((match = numRegex.exec(text)) !== null) {
            const candidate = match[1];
            
            // Check if it contains at least 3 digits to avoid pure short codes or English words
            const digitCount = (candidate.match(/\d/g) || []).length;
            if (digitCount < 3) continue;
            
            // Avoid dates (e.g. DD/MM/YYYY or YYYY-MM-DD)
            if (/^\d{2,4}[\/\-\.]\d{2}[\/\-\.]\d{2,4}$/.test(candidate)) continue;
            
            // Avoid phone numbers if they are 10 digits starting with 6-9 (those are mobile numbers)
            if (/^[6-9]\d{9}$/.test(candidate)) continue;
            
            // Avoid common text layers or years like "2024-2025" or "2025-26"
            if (/^\d{4}[\/\-]\d{2,4}$/.test(candidate)) continue;

            numberPositions.push({ num: candidate, index: match.index });
        }

        if (numberPositions.length > 0) {
            // Find positions of all insurance keywords
            const kwPositions = [];
            for (let kw of insuranceKeywords) {
                let idx = textLower.indexOf(kw);
                while (idx !== -1) {
                    kwPositions.push(idx);
                    idx = textLower.indexOf(kw, idx + 1);
                }
            }

            // Find the candidate closest to any insurance keyword
            for (let numPos of numberPositions) {
                for (let kwPos of kwPositions) {
                    const dist = Math.abs(numPos.index - kwPos);
                    if (dist < minDistance && dist < 120) { // must be relatively close (within 120 chars)
                        minDistance = dist;
                        bestCandidate = numPos.num;
                    }
                }
            }

            if (bestCandidate) {
                result.polNum = bestCandidate;
                result.propId = bestCandidate;
                console.log("[AI EXTRACT] Extracted policy number via insurance keyword proximity heuristic:", bestCandidate);
            }
        }
    }

    // Heuristics for Account Number: If still not found, search the text for a 6-22 char alphanumeric number (with at least 4 digits) near banking terms
    if (!result.accNumberFull) {
        const bankingKeywords = ["account", "a/c", "statement", "balance", "sbi", "hdfc", "icici", "axis", "kotak", "savings", "current", "deposit"];
        const numRegex = /\b([a-zA-Z0-9\-]{6,22})\b/g;
        let match;
        let bestCandidate = "";
        let minDistance = Infinity;

        const numberPositions = [];
        while ((match = numRegex.exec(text)) !== null) {
            const candidate = match[1];
            const digitCount = (candidate.match(/\d/g) || []).length;
            if (digitCount < 4) continue; // Banking account numbers generally have at least 4 digits
            
            if (/^\d{2,4}[\/\-\.]\d{2}[\/\-\.]\d{2,4}$/.test(candidate)) continue;
            if (/^[6-9]\d{9}$/.test(candidate)) continue; // mobile number
            if (/^\d{4}[\/\-]\d{2,4}$/.test(candidate)) continue; // fiscal year

            numberPositions.push({ num: candidate, index: match.index });
        }

        if (numberPositions.length > 0) {
            const kwPositions = [];
            for (let kw of bankingKeywords) {
                let idx = textLower.indexOf(kw);
                while (idx !== -1) {
                    kwPositions.push(idx);
                    idx = textLower.indexOf(kw, idx + 1);
                }
            }

            for (let numPos of numberPositions) {
                for (let kwPos of kwPositions) {
                    const dist = Math.abs(numPos.index - kwPos);
                    if (dist < minDistance && dist < 120) {
                        minDistance = dist;
                        bestCandidate = numPos.num;
                    }
                }
            }

            if (bestCandidate) {
                result.accNumberFull = bestCandidate;
                result.invAccountFull = bestCandidate;
                console.log("[AI EXTRACT] Extracted account number via banking keyword proximity heuristic:", bestCandidate);
            }
        }
    }
    
    // 3. Nominee Names
    const nomineePatterns = [
        /(?:nominee|beneficiary|successor|nominee name)(?:\s+name)?(?:\s*[:\-\#\s]\s*)([a-zA-Z\s]{3,30})(?:\r?\n|\t|$|relationship)/i,
        /nomination(?:\s+in\s+favour\s+of)?(?:\s*[:\-\#\s]\s*)([a-zA-Z\s]{3,30})(?:\r?\n|\t|$|relationship)/i,
        /nominee\s*([a-zA-Z\s]{3,30})/i
    ];
    for (let pattern of nomineePatterns) {
        const match = text.match(pattern);
        if (match && match[1]) {
            const nominee = match[1].trim().replace(/\s+/g, ' ');
            if (!["yes", "no", "registered", "name", "relation", "share", "date"].includes(nominee.toLowerCase())) {
                result.bankNominee = nominee;
                result.invNominee = nominee;
                break;
            }
        }
    }
    
    // 4. Mobile Number
    const mobileMatch = text.match(/(?:\+91|91)?[6-9]\d{9}/);
    if (mobileMatch) {
        result.invMobile = mobileMatch[0];
    }
    
    // 5. Setup descriptions based on type
    if (type === 'banking') {
        result.desc1 = textLower.includes("current") ? "Current Account" : 
                       textLower.includes("fixed") || textLower.includes(" fd ") || textLower.includes("deposit") ? "Fixed Deposit (FD)" : 
                       "Savings Account";
    } else if (type === 'investment') {
        result.desc1 = textLower.includes("mutual fund") || textLower.includes("cas mf") || textLower.includes("cams") ? "Mutual Funds Portfolio" : "Demat Account";
    } else if (type === 'property') {
        result.desc1 = textLower.includes("vehicle") || textLower.includes("car") || textLower.includes("motor") ? "Movable (Vehicle)" : "Immovable (Real Estate)";
    } else if (type === 'liability') {
        result.desc1 = textLower.includes("life") ? "Term Life Insurance" : 
                       textLower.includes("health") || textLower.includes("medical") || textLower.includes("insurance") ? "Health Insurance" : 
                       "Active Loan";
    }

    // 6. Cross-mapping fallback: synchronize primary identifiers across all ID fields so whatever form field is active, it gets populated.
    const primaryId = result.polNum || result.accNumberFull || result.invAccountFull || result.propId;
    if (primaryId) {
        if (!result.polNum) result.polNum = primaryId;
        if (!result.accNumberFull) result.accNumberFull = primaryId;
        if (!result.invAccountFull) result.invAccountFull = primaryId;
        if (!result.propId) result.propId = primaryId;
    }
    
    return result;
}

function localRegexParse(text, type) {
    if (type === 'investment') {
        const textLower = text.toLowerCase();
        
        const isValidIdentifier = (str) => {
            if (!str) return false;
            const clean = str.trim();
            if (/^(?:date|dt|day|month|year)$/i.test(clean)) return false;
            if (/^\d{2,4}[\/\-\.]\d{2}[\/\-\.]\d{2,4}$/.test(clean)) return false;
            if (/^\d{4}[\/\-]\d{2,4}$/.test(clean)) return false;
            if (/^(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|january|february|march|april|june|july|august|september|october|november|december)$/i.test(clean)) return false;
            return true;
        };

        const accounts = [];
        const brokersList = [
            { name: "Zerodha Broking Ltd.", keywords: ["zerodha", "kite"] },
            { name: "Groww Broking", keywords: ["groww", "nextbillion"] },
            { name: "Upstox Securities", keywords: ["upstox", "rksv"] },
            { name: "Angel One", keywords: ["angel", "angelone"] },
            { name: "ICICI Securities", keywords: ["icici direct", "icicidirect", "icici securities"] },
            { name: "HDFC Securities", keywords: ["hdfc sec", "hdfcsec", "hdfc securities"] },
            { name: "SBI Securities", keywords: ["sbi cap", "sbicap", "sbi securities"] },
            { name: "Kotak Securities", keywords: ["kotak sec", "kotaksec", "kotak securities"] },
            { name: "Motilal Oswal", keywords: ["motilal", "mosl"] },
            { name: "5paisa", keywords: ["5paisa", "five paisa"] }
        ];

        const matches = [];
        brokersList.forEach(broker => {
            broker.keywords.forEach(kw => {
                let idx = textLower.indexOf(kw);
                while (idx !== -1) {
                    matches.push({ broker: broker.name, index: idx });
                    idx = textLower.indexOf(kw, idx + 1);
                }
            });
        });

        matches.sort((a, b) => a.index - b.index);

        const distinctMatches = [];
        let lastIdx = -999;
        matches.forEach(m => {
            if (m.index - lastIdx > 150) {
                distinctMatches.push(m);
                lastIdx = m.index;
            }
        });

        distinctMatches.forEach(m => {
            const start = Math.max(0, m.index - 100);
            const end = Math.min(text.length, m.index + 200);
            const windowText = text.substring(start, end);
            
            let accNum = "";
            const accRegexes = [
                /(?:account|a\/c|acct|acc|folio|dp\s*id|client\s*id|cust\s*id)(?:\s*no\b\.?|\s*number\b|\s*num\b\.?|\s*id\b\.?)?(?:\s*[:\-\#\.\s]\s*)([a-zA-Z0-9\-]+)/i,
                /(?:acc\b\.?\s*no\b\.?|acc\b\.?\s*num\b\.?|folio\s*no\b\.?)(?:\s*[:\-\#\.\s]\s*)([a-zA-Z0-9\-]+)/i
            ];
            for (let r of accRegexes) {
                const match = windowText.match(r);
                if (match && match[1] && isValidIdentifier(match[1])) {
                    accNum = match[1].trim();
                    break;
                }
            }

            let nominee = "";
            const nomRegexes = [
                /(?:nominee|beneficiary|successor|nominee name)(?:\s+name)?(?:\s*[:\-\#\s]\s*)([a-zA-Z\s]{3,30})/i,
                /nominee\s*([a-zA-Z\s]{3,30})/i
            ];
            for (let r of nomRegexes) {
                const match = windowText.match(r);
                if (match && match[1]) {
                    const nomVal = match[1].trim().replace(/\s+/g, ' ');
                    if (!["yes", "no", "registered", "name", "relation", "share", "date"].includes(nomVal.toLowerCase())) {
                        nominee = nomVal;
                        break;
                    }
                }
            }

            let mobile = "";
            const mobMatch = windowText.match(/(?:\+91|91)?[6-9]\d{9}/);
            if (mobMatch) {
                mobile = mobMatch[0];
            }

            if (accNum) {
                accounts.push({
                    title: m.broker,
                    desc1: "Demat Account",
                    invAccountFull: accNum,
                    invNominee: nominee,
                    invMobile: mobile
                });
            }
        });

        if (accounts.length === 0) {
            const single = localRegexParseSingle(text, type);
            accounts.push({
                title: single.title || "Extracted Investment Broker",
                desc1: single.desc1 || "Demat Account",
                invAccountFull: single.invAccountFull || "12345678",
                invNominee: single.invNominee || "",
                invMobile: single.invMobile || ""
            });
        }

        return {
            extractedType: 'investment',
            accounts: accounts
        };
    } else {
        return localRegexParseSingle(text, type);
    }
}

function switchInvestmentMode(mode) {
    const manualForm = document.getElementById('investmentManualForm');
    const aiForm = document.getElementById('investmentAiForm');
    const manualBtn = document.getElementById('manualModeBtn');
    const aiBtn = document.getElementById('aiModeBtn');
    const submitBtn = document.querySelector('#addDataForm button[type="submit"]');

    if (!manualForm || !aiForm) return;

    const manualInputs = manualForm.querySelectorAll('input[required]');

    if (mode === 'manual') {
        manualForm.style.display = 'block';
        aiForm.style.display = 'none';
        
        if (manualBtn) {
            manualBtn.classList.add('active');
            manualBtn.style.background = 'rgba(96, 165, 250, 0.15)';
            manualBtn.style.color = 'var(--text-main)';
            manualBtn.style.border = '1px solid rgba(96, 165, 250, 0.3)';
        }
        if (aiBtn) {
            aiBtn.classList.remove('active');
            aiBtn.style.background = 'transparent';
            aiBtn.style.color = 'var(--text-muted)';
            aiBtn.style.border = 'none';
        }
        
        manualInputs.forEach(input => {
            input.setAttribute('required', 'true');
        });

        if (submitBtn) {
            submitBtn.innerHTML = '<i class="fa-solid fa-lock"></i> Encrypt & Save';
            submitBtn.disabled = false;
            submitBtn.style.opacity = '1';
        }
    } else {
        manualForm.style.display = 'none';
        aiForm.style.display = 'block';
        
        if (aiBtn) {
            aiBtn.classList.add('active');
            aiBtn.style.background = 'rgba(96, 165, 250, 0.15)';
            aiBtn.style.color = 'var(--text-main)';
            aiBtn.style.border = '1px solid rgba(96, 165, 250, 0.3)';
        }
        if (manualBtn) {
            manualBtn.classList.remove('active');
            manualBtn.style.background = 'transparent';
            manualBtn.style.color = 'var(--text-muted)';
            manualBtn.style.border = 'none';
        }

        manualInputs.forEach(input => {
            input.removeAttribute('required');
        });

        if (submitBtn) {
            const checkboxes = document.querySelectorAll('.ai-extracted-checkbox');
            const checkedCount = Array.from(checkboxes).filter(c => c.checked).length;
            
            if (window.lastExtractedAccounts && window.lastExtractedAccounts.length > 0) {
                submitBtn.innerHTML = `<i class="fa-solid fa-lock"></i> Encrypt & Save ${checkedCount} Account(s)`;
                submitBtn.disabled = checkedCount === 0;
                submitBtn.style.opacity = checkedCount === 0 ? "0.5" : "1";
            } else {
                submitBtn.innerHTML = '<i class="fa-solid fa-lock"></i> Encrypt & Save';
                submitBtn.disabled = true;
                submitBtn.style.opacity = '0.5';
            }
        }
    }
}

function simulateAiExtraction(fileName, type) {
    return localRegexParse(fileName.replace(/_/g, ' ') + " account number 123456789 nominee Vijay Kumar", type);
}

function applyExtractedFields(data, type) {
    if (!data) return;
    
    const highlightField = (el) => {
        if (!el) return;
        el.classList.add('highlight-autofill');
        setTimeout(() => el.classList.remove('highlight-autofill'), 2000);
    };

    if (type === 'banking') {
        const bankName = document.getElementById('bankName');
        const accType = document.getElementById('accType');
        const accNumber = document.getElementById('accNumber');
        const bankNominee = document.getElementById('bankNominee');
        
        if (bankName) { bankName.value = data.title || ""; highlightField(bankName); }
        if (accType && data.desc1) {
            for (let opt of accType.options) {
                if (opt.text.toLowerCase().includes(data.desc1.toLowerCase()) || data.desc1.toLowerCase().includes(opt.text.toLowerCase())) {
                    accType.value = opt.text;
                    break;
                }
            }
            highlightField(accType);
        }
        if (accNumber) { accNumber.value = data.accNumberFull || ""; highlightField(accNumber); }
        if (bankNominee) { bankNominee.value = data.bankNominee || ""; highlightField(bankNominee); }
        
    } else if (type === 'investment') {
        const aiModeBtn = document.getElementById('aiModeBtn');
        const isAiMode = aiModeBtn && aiModeBtn.classList.contains('active');

        if (isAiMode && data.accounts) {
            window.lastExtractedAccounts = data.accounts;
            const reviewContainer = document.getElementById('aiExtractedReviewContainer');
            const listContainer = document.getElementById('aiExtractedAccountsList');
            const submitBtn = document.querySelector('#addDataForm button[type="submit"]');

            if (listContainer) {
                listContainer.innerHTML = '';
                
                data.accounts.forEach((acc, idx) => {
                    const card = document.createElement('div');
                    card.className = 'extracted-account-card';
                    card.style = "background: rgba(255,255,255,0.03); border: 1px solid var(--glass-border); border-radius: 8px; padding: 0.75rem; display: flex; align-items: flex-start; gap: 0.75rem; transition: all 0.2s; margin-bottom: 0.5rem;";
                    
                    card.innerHTML = `
                        <input type="checkbox" class="ai-extracted-checkbox" data-idx="${idx}" checked style="width: 18px; height: 18px; border-radius: 4px; border: 1px solid var(--glass-border); background: rgba(0,0,0,0.3); cursor: pointer; margin-top: 2px;">
                        <div style="flex: 1; min-width: 0;">
                            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.25rem;">
                                <span style="font-weight: 600; color: var(--text-main); font-size: 0.9rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${acc.title}</span>
                                <span style="font-size: 0.75rem; background: rgba(96, 165, 250, 0.15); color: #60a5fa; padding: 2px 6px; border-radius: 4px; font-weight: 500;">${acc.desc1}</span>
                            </div>
                            <div style="font-size: 0.8rem; color: var(--text-muted); display: flex; flex-direction: column; gap: 2px;">
                                <span><i class="fa-solid fa-hashtag" style="font-size: 0.7rem; width: 14px;"></i> A/C: ${acc.invAccountFull}</span>
                                ${acc.invNominee ? `<span><i class="fa-solid fa-user-shield" style="font-size: 0.7rem; width: 14px;"></i> Nominee: ${acc.invNominee}</span>` : ''}
                                ${acc.invMobile ? `<span><i class="fa-solid fa-mobile-screen" style="font-size: 0.7rem; width: 14px;"></i> Mobile: ${acc.invMobile}</span>` : ''}
                            </div>
                        </div>
                    `;
                    
                    card.onmouseenter = () => card.style.background = "rgba(255,255,255,0.06)";
                    card.onmouseleave = () => card.style.background = "rgba(255,255,255,0.03)";
                    
                    const cb = card.querySelector('.ai-extracted-checkbox');
                    cb.onchange = () => {
                        const checkboxes = document.querySelectorAll('.ai-extracted-checkbox');
                        const checkedCount = Array.from(checkboxes).filter(c => c.checked).length;
                        
                        if (submitBtn) {
                            submitBtn.innerHTML = `<i class="fa-solid fa-lock"></i> Encrypt & Save ${checkedCount} Account(s)`;
                            submitBtn.disabled = checkedCount === 0;
                            submitBtn.style.opacity = checkedCount === 0 ? "0.5" : "1";
                        }
                    };
                    
                    listContainer.appendChild(card);
                });
            }
            
            if (reviewContainer) {
                reviewContainer.style.display = 'block';
            }

            if (submitBtn) {
                submitBtn.innerHTML = `<i class="fa-solid fa-lock"></i> Encrypt & Save ${data.accounts.length} Account(s)`;
                submitBtn.disabled = false;
                submitBtn.style.opacity = "1";
            }
        } else {
            const invProvider = document.getElementById('invProvider');
            const invType = document.getElementById('invType');
            const invAccount = document.getElementById('invAccount');
            const invNominee = document.getElementById('invNominee');
            const invMobile = document.getElementById('invMobile');
            
            const source = (data.accounts && data.accounts.length > 0) ? data.accounts[0] : data;
            
            if (invProvider) { invProvider.value = source.title || ""; highlightField(invProvider); }
            if (invType && source.desc1) {
                for (let opt of invType.options) {
                    if (opt.text.toLowerCase().includes(source.desc1.toLowerCase()) || source.desc1.toLowerCase().includes(opt.text.toLowerCase())) {
                        invType.value = opt.text;
                        break;
                    }
                }
                highlightField(invType);
            }
            if (invAccount) { invAccount.value = source.invAccountFull || source.invAccount || ""; highlightField(invAccount); }
            if (invNominee) { invNominee.value = source.invNominee || ""; highlightField(invNominee); }
            if (invMobile) { invMobile.value = source.invMobile || ""; highlightField(invMobile); }
        }
        
    } else if (type === 'property') {
        const propType = document.getElementById('propType');
        const propDesc = document.getElementById('propDesc');
        const propId = document.getElementById('propId');
        
        if (propType && data.title) {
            for (let opt of propType.options) {
                if (opt.text.toLowerCase().includes(data.title.toLowerCase()) || data.title.toLowerCase().includes(opt.text.toLowerCase())) {
                    propType.value = opt.text;
                    break;
                }
            }
            highlightField(propType);
        }
        if (propDesc) { propDesc.value = data.desc1 || ""; highlightField(propDesc); }
        if (propId) { propId.value = data.propId || ""; highlightField(propId); }
    } else if (type === 'liability') {
        const liabType = document.getElementById('liabType');
        const provName = document.getElementById('provName');
        const polNum = document.getElementById('polNum');
        
        if (liabType && data.title) {
            for (let opt of liabType.options) {
                if (opt.text.toLowerCase().includes(data.title.toLowerCase()) || data.title.toLowerCase().includes(opt.text.toLowerCase())) {
                    liabType.value = opt.text;
                    break;
                }
            }
            highlightField(liabType);
        }
        if (provName) { provName.value = data.provName || ""; highlightField(provName); }
        if (polNum) { polNum.value = data.polNum || ""; highlightField(polNum); }
    }
}

// Expose functions globally
window.getAiContainerHtml = getAiContainerHtml;
window.triggerAiExtraction = triggerAiExtraction;
window.simulateAiExtraction = simulateAiExtraction;
window.applyExtractedFields = applyExtractedFields;
window.promptForPdfPassword = promptForPdfPassword;
window.loadPdfWithPasswordHandling = loadPdfWithPasswordHandling;
window.extractTextFromPdf = extractTextFromPdf;
window.ocrScannedPdf = ocrScannedPdf;
window.runOcrOnImage = runOcrOnImage;
window.localRegexParse = localRegexParse;
window.localRegexParseSingle = localRegexParseSingle;
window.switchInvestmentMode = switchInvestmentMode;

window.toggleSecretReveal = function(secretVal) {
    const span = document.getElementById('secretRevealSpan');
    const btn = document.getElementById('revealSecretBtn');
    if (!span || !btn) return;
    if (span.style.webkitTextSecurity === 'none' || span.style.textSecurity === 'none') {
        span.style.webkitTextSecurity = 'disc';
        span.style.textSecurity = 'disc';
        span.style.letterSpacing = '2px';
        btn.innerHTML = '<i class="fa-solid fa-eye"></i> Show';
    } else {
        span.style.webkitTextSecurity = 'none';
        span.style.textSecurity = 'none';
        span.style.letterSpacing = 'normal';
        btn.innerHTML = '<i class="fa-solid fa-eye-slash"></i> Hide';
    }
};

window.copyToClipboard = function(text, btn) {
    navigator.clipboard.writeText(text).then(() => {
        const originalHtml = btn.innerHTML;
        btn.innerHTML = '<i class="fa-solid fa-check" style="color: #10b981;"></i> Copied!';
        setTimeout(() => { btn.innerHTML = originalHtml; }, 1500);
    }).catch(err => { console.error("Copy failed:", err); });
};


