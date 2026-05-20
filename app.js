import { auth, googleProvider, db } from './firebase-config.js';
import { signInWithEmailAndPassword, createUserWithEmailAndPassword, signInWithPopup } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import { doc, getDoc, setDoc } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

// Modal Logic
const modal = document.getElementById('loginModal');
const howItWorksModal = document.getElementById('howItWorksModal');
const securityModal = document.getElementById('securityModal');
let isLoginMode = true;

function openHowItWorksModal() {
    if (howItWorksModal) {
        howItWorksModal.classList.add('active');
    }
}

function closeHowItWorksModal() {
    if (howItWorksModal) {
        howItWorksModal.classList.remove('active');
    }
}

function openSecurityModal() {
    if (securityModal) {
        securityModal.classList.add('active');
    }
}

function closeSecurityModal() {
    if (securityModal) {
        securityModal.classList.remove('active');
    }
}

function openLoginModal() {
    if (modal) {
        modal.classList.add('active');
    }
}

function closeLoginModal() {
    if (modal) {
        modal.classList.remove('active');
    }
}

function toggleAuthMode() {
    isLoginMode = !isLoginMode;
    const header = document.querySelector('.auth-header h2');
    const p = document.querySelector('.auth-header p');
    const btn = document.querySelector('.auth-container button');
    const switchTxt = document.querySelector('.auth-switch');

    if (isLoginMode) {
        header.innerText = "Access Your Vault";
        p.innerText = "Enter your credentials to securely access your data.";
        btn.innerText = "Secure Login";
        switchTxt.innerHTML = 'New to The Last Words? <a href="#" onclick="toggleAuthMode()">Create a Vault</a>';
    } else {
        header.innerText = "Create Your Vault";
        p.innerText = "Start securing your digital and physical assets today.";
        btn.innerText = "Create Account";
        switchTxt.innerHTML = 'Already have a Vault? <a href="#" onclick="toggleAuthMode()">Secure Login</a>';
    }
}

async function handleLogin(e) {
    e.preventDefault();
    const email = document.getElementById('email').value;
    const password = document.getElementById('password').value;

    try {
        if (isLoginMode) {
            // Firebase Login
            const userCredential = await signInWithEmailAndPassword(auth, email, password);
            // Derive encryption key to ensure they entered the right password for decryption
            await SecureVault.unlockVault(password);
            
            // Verify payload to confirm correct vault password
            const userDoc = await getDoc(doc(db, "users", userCredential.user.uid));
            if (userDoc.exists()) {
                const checkPayload = userDoc.data().vaultCheck;
                try {
                    await SecureVault.decrypt(checkPayload);
                } catch(err) {
                    alert("Incorrect Master Password for vault decryption.");
                    return;
                }
            }
        } else {
            // Firebase Registration
            const userCredential = await createUserWithEmailAndPassword(auth, email, password);
            await SecureVault.unlockVault(password);
            
            // Store a check payload encrypted with this password
            const checkPayload = await SecureVault.encrypt("vault_valid");
            await setDoc(doc(db, "users", userCredential.user.uid), {
                vaultCheck: checkPayload,
                email: email
            });
        }

        // Hold password in session for dashboard encryption/decryption
        sessionStorage.setItem('vault_master', password);
        localStorage.setItem('user_uid', auth.currentUser.uid);

        window.location.href = "dashboard.html";
    } catch (err) {
        console.error(err);
        alert("Authentication failed: " + err.message);
    }
}

async function handleGoogleLogin() {
    try {
        const result = await signInWithPopup(auth, googleProvider);
        const user = result.user;
        
        // For Google Sign-in, we use their UID as a base entropy to generate a vault master key automatically, 
        // OR we can prompt them for a master password. 
        // Since we are simulating a zero-knowledge vault, let's use their UID combined with their email as a mock password for now.
        const mockPassword = user.uid + user.email;
        await SecureVault.unlockVault(mockPassword);

        const userDoc = await getDoc(doc(db, "users", user.uid));
        if (!userDoc.exists()) {
            const checkPayload = await SecureVault.encrypt("vault_valid");
            await setDoc(doc(db, "users", user.uid), {
                vaultCheck: checkPayload,
                email: user.email,
                provider: 'google'
            });
        }

        sessionStorage.setItem('vault_master', mockPassword);
        localStorage.setItem('user_uid', user.uid);
        
        window.location.href = "dashboard.html";
    } catch(err) {
        console.error(err);
        alert("Google Sign-In failed: " + err.message);
    }
}

// Close modal when clicking outside
window.addEventListener('click', (e) => {
    if (e.target === modal) {
        closeLoginModal();
    }
    if (e.target === howItWorksModal) {
        closeHowItWorksModal();
    }
    if (e.target === securityModal) {
        closeSecurityModal();
    }
});

// Expose functions to window for inline onclick handlers
window.openLoginModal = openLoginModal;
window.closeLoginModal = closeLoginModal;
window.openHowItWorksModal = openHowItWorksModal;
window.closeHowItWorksModal = closeHowItWorksModal;
window.openSecurityModal = openSecurityModal;
window.closeSecurityModal = closeSecurityModal;
window.toggleAuthMode = toggleAuthMode;
window.handleLogin = handleLogin;
window.handleGoogleLogin = handleGoogleLogin;
