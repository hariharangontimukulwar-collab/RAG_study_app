document.addEventListener('DOMContentLoaded', () => {
    const toggleThemeButton = document.getElementById('theme-toggle');
    const applyTheme = () => {
        const theme = localStorage.getItem('theme') || 'light';
        document.documentElement.setAttribute('data-theme', theme);
        if (toggleThemeButton) {
            toggleThemeButton.textContent = theme === 'light' ? 'Dark Mode' : 'Light Mode';
        }
    };

    applyTheme();

    if (toggleThemeButton) {
        toggleThemeButton.addEventListener('click', () => {
            const currentTheme = document.documentElement.getAttribute('data-theme');
            const newTheme = currentTheme === 'light' ? 'dark' : 'light';
            document.documentElement.setAttribute('data-theme', newTheme);
            localStorage.setItem('theme', newTheme);
            toggleThemeButton.textContent = newTheme === 'light' ? 'Dark Mode' : 'Light Mode';
        });
    }

    const forms = document.querySelectorAll('form');
    let resetEmail = '';

    async function fetchSessionUser() {
        try {
            const response = await fetch('/api/me', { credentials: 'same-origin' });
            if (!response.ok) return null;
            const data = await response.json();
            return data.user || null;
        } catch {
            return null;
        }
    }

    // Client-side session check for home/profile (server also protects these routes)
    if (window.location.pathname === '/home' || window.location.pathname === '/profile') {
        fetchSessionUser().then((user) => {
            if (!user) {
                window.location.href = '/login';
                return;
            }
            if (window.location.pathname === '/home') {
                const userNameSpan = document.getElementById('user-name');
                if (userNameSpan) {
                    userNameSpan.textContent = user.firstName || 'User';
                }
            }
        });
    }

    // Forgot password
    const emailSection = document.getElementById('email-section');
    const passcodeSection = document.getElementById('passcode-section');
    const submitEmailButton = document.getElementById('submit-email');
    const verifyPasscodeButton = document.getElementById('verify-passcode');
    const errorMessage = document.getElementById('error-message');

    if (window.location.pathname === '/forgot-password') {
        resetEmail = sessionStorage.getItem('resetEmail') || '';
    }

    if (submitEmailButton) {
        submitEmailButton.addEventListener('click', async () => {
            const email = document.getElementById('email').value.trim();
            if (!email) {
                errorMessage.textContent = 'Email is required';
                return;
            }
            try {
                const response = await fetch('/api/check-email', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    credentials: 'same-origin',
                    body: JSON.stringify({ email }),
                });
                const result = await response.json();
                if (response.ok && result.success) {
                    resetEmail = email.toLowerCase().trim();
                    sessionStorage.setItem('resetEmail', resetEmail);
                    emailSection.style.display = 'none';
                    passcodeSection.style.display = 'block';
                    errorMessage.textContent = '';
                } else {
                    errorMessage.textContent = result.message || 'Unable to start reset';
                }
            } catch (error) {
                console.error('Error during email check:', error);
                errorMessage.textContent = 'An error occurred. Please try again.';
            }
        });
    }

    if (verifyPasscodeButton) {
        verifyPasscodeButton.addEventListener('click', async () => {
            const passcode = document.getElementById('passcode').value.trim();
            if (!passcode) {
                errorMessage.textContent = 'Passcode is required';
                return;
            }
            if (!resetEmail) {
                errorMessage.textContent = 'Email not set. Please go back and enter your email again.';
                return;
            }
            try {
                const response = await fetch('/api/verify-passcode', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    credentials: 'same-origin',
                    body: JSON.stringify({ email: resetEmail, passcode }),
                });
                const result = await response.json();
                if (response.ok && result.success) {
                    sessionStorage.removeItem('resetEmail');
                    window.location.href = '/reset-password';
                } else {
                    errorMessage.textContent = result.message || 'Passcode verification failed.';
                }
            } catch (error) {
                console.error('Error during passcode verification:', error);
                errorMessage.textContent = 'An error occurred while verifying the passcode. Please try again.';
            }
        });
    }

    // Profile page — session identity only (no email query param)
    if (window.location.pathname === '/profile') {
        const profileDetails = document.getElementById('profile-details');
        const editProfileForm = document.getElementById('edit-profile-form');
        const editProfileButton = document.getElementById('edit-profile-button');
        const cancelEditButton = document.getElementById('cancel-edit-button');

        const loadProfile = () => {
            fetch('/api/profile', { credentials: 'same-origin' })
                .then((response) => response.json().then((result) => ({ ok: response.ok, result })))
                .then(({ ok, result }) => {
                    if (!ok) {
                        if (result.message === 'Authentication required') {
                            window.location.href = '/login';
                            return;
                        }
                        alert(result.message || 'Failed to load profile.');
                        return;
                    }
                    document.getElementById('profile-firstName').textContent = result.firstName || 'N/A';
                    document.getElementById('profile-lastName').textContent = result.lastName || 'N/A';
                    document.getElementById('profile-mobile').textContent = result.mobile || 'N/A';
                    document.getElementById('profile-email').textContent = result.email || 'N/A';
                    document.getElementById('profile-dateOfBirth').textContent = result.dateOfBirth || 'N/A';
                    document.getElementById('profile-age').textContent = result.age || 'N/A';
                    document.getElementById('profile-gender').textContent = result.gender || 'N/A';
                    document.getElementById('profile-profession').textContent = result.profession || 'N/A';
                    document.getElementById('profile-studyField-value').textContent = result.studyField || 'N/A';
                    document.getElementById('profile-jobRole-value').textContent = result.jobRole || 'N/A';
                    document.getElementById('profile-otherProfession-value').textContent = result.otherProfession || 'N/A';
                    document.getElementById('profile-fullname').textContent = `${result.firstName || 'User'} ${result.lastName || ''} Profile`;

                    document.getElementById('edit-firstName').value = result.firstName || '';
                    document.getElementById('edit-lastName').value = result.lastName || '';
                    document.getElementById('edit-mobile').value = result.mobile || '';
                    document.getElementById('edit-email').value = result.email || '';
                    document.getElementById('edit-email').setAttribute('readonly', 'readonly');
                    document.getElementById('edit-dateOfBirth').value = result.dateOfBirth || '';
                    document.getElementById('edit-age').value = result.age || '';
                    document.getElementById('edit-gender').value = result.gender || '';
                    document.getElementById('edit-profession').value = result.profession || '';
                    document.getElementById('edit-studyField').value = result.studyField || '';
                    document.getElementById('edit-jobRole').value = result.jobRole || '';
                    document.getElementById('edit-otherProfession').value = result.otherProfession || '';

                    const professionSelect = document.getElementById('edit-profession');
                    const professionSubfield = document.getElementById('edit-profession-subfield');
                    const studyFieldInput = document.getElementById('edit-studyField');
                    const jobRoleInput = document.getElementById('edit-jobRole');
                    const otherProfessionInput = document.getElementById('edit-otherProfession');
                    if (professionSelect.value === 'student') {
                        professionSubfield.style.display = 'block';
                        studyFieldInput.style.display = 'block';
                        studyFieldInput.setAttribute('required', 'true');
                        jobRoleInput.style.display = 'none';
                        otherProfessionInput.style.display = 'none';
                    } else if (professionSelect.value === 'employee') {
                        professionSubfield.style.display = 'block';
                        jobRoleInput.style.display = 'block';
                        jobRoleInput.setAttribute('required', 'true');
                        studyFieldInput.style.display = 'none';
                        otherProfessionInput.style.display = 'none';
                    } else if (professionSelect.value === 'other') {
                        professionSubfield.style.display = 'block';
                        otherProfessionInput.style.display = 'block';
                        otherProfessionInput.setAttribute('required', 'true');
                        studyFieldInput.style.display = 'none';
                        jobRoleInput.style.display = 'none';
                    } else {
                        professionSubfield.style.display = 'none';
                        studyFieldInput.style.display = 'none';
                        jobRoleInput.style.display = 'none';
                        otherProfessionInput.style.display = 'none';
                    }
                })
                .catch((error) => {
                    console.error('Error fetching profile:', error);
                    alert('An error occurred while loading your profile.');
                });
        };

        loadProfile();

        if (editProfileButton) {
            editProfileButton.addEventListener('click', () => {
                profileDetails.style.display = 'none';
                editProfileForm.style.display = 'block';
                editProfileButton.style.display = 'none';
            });
        }

        if (cancelEditButton) {
            cancelEditButton.addEventListener('click', () => {
                profileDetails.style.display = 'block';
                editProfileForm.style.display = 'none';
                editProfileButton.style.display = 'block';
                errorMessage.textContent = '';
                loadProfile();
            });
        }

        if (editProfileForm) {
            editProfileForm.addEventListener('submit', async (e) => {
                e.preventDefault();
                const formData = new FormData(editProfileForm);
                const errorDiv = document.getElementById('error-message');
                // Email is not trusted from the form; server uses session identity
                formData.delete('email');

                try {
                    const response = await fetch('/api/update-profile', {
                        method: 'POST',
                        body: formData,
                        credentials: 'same-origin',
                    });
                    const result = await response.json();
                    if (response.ok) {
                        profileDetails.style.display = 'block';
                        editProfileForm.style.display = 'none';
                        editProfileButton.style.display = 'block';
                        errorDiv.textContent = '';
                        loadProfile();
                    } else {
                        errorDiv.textContent = result.message || 'Failed to update profile.';
                    }
                } catch (error) {
                    console.error('Error updating profile:', error);
                    errorDiv.textContent = 'An error occurred while communicating with the server. Please try again.';
                }
            });
        }
    }

    const backButton = document.getElementById('back-button');
    if (backButton) {
        backButton.addEventListener('click', () => {
            window.location.href = '/home';
        });
    }

    const logoutButton = document.getElementById('logout-button');
    if (logoutButton) {
        logoutButton.addEventListener('click', async () => {
            try {
                await fetch('/logout', { method: 'POST', credentials: 'same-origin' });
            } catch (error) {
                console.error('Error during logout:', error);
            }
            localStorage.removeItem('userEmail');
            window.location.href = '/login';
        });
    }

    forms.forEach((form) => {
        const professionSelect = form.querySelector('#profession');
        const studyFieldInput = form.querySelector('#studyField');
        const jobRoleInput = form.querySelector('#jobRole');
        const otherProfessionInput = form.querySelector('#otherProfession');
        const professionSubfield = form.querySelector('#profession-subfield');

        if (professionSelect && professionSubfield) {
            professionSelect.addEventListener('change', () => {
                studyFieldInput.style.display = 'none';
                jobRoleInput.style.display = 'none';
                otherProfessionInput.style.display = 'none';
                professionSubfield.style.display = 'none';

                if (professionSelect.value === 'student') {
                    professionSubfield.style.display = 'block';
                    studyFieldInput.style.display = 'block';
                    studyFieldInput.setAttribute('required', 'true');
                    jobRoleInput.removeAttribute('required');
                    otherProfessionInput.removeAttribute('required');
                } else if (professionSelect.value === 'employee') {
                    professionSubfield.style.display = 'block';
                    jobRoleInput.style.display = 'block';
                    jobRoleInput.setAttribute('required', 'true');
                    studyFieldInput.removeAttribute('required');
                    otherProfessionInput.removeAttribute('required');
                } else if (professionSelect.value === 'other') {
                    professionSubfield.style.display = 'block';
                    otherProfessionInput.style.display = 'block';
                    otherProfessionInput.setAttribute('required', 'true');
                    studyFieldInput.removeAttribute('required');
                    jobRoleInput.removeAttribute('required');
                } else {
                    studyFieldInput.removeAttribute('required');
                    jobRoleInput.removeAttribute('required');
                    otherProfessionInput.removeAttribute('required');
                }
            });
        }

        if (form.id === 'signup-form' || form.id === 'login-form' || form.id === 'reset-form') {
            form.addEventListener('submit', async function (e) {
                e.preventDefault();
                const inputs = form.querySelectorAll('input');
                const selects = form.querySelectorAll('select');
                let isValid = true;
                let errorMsg = '';
                const errorDiv = form.querySelector('.error-message') || document.createElement('div');

                inputs.forEach((input) => {
                    const value = input.value.trim();
                    const name = input.name;

                    if (!value && input.hasAttribute('required')) {
                        errorMsg = `${input.placeholder || name} is required.`;
                        input.focus();
                        isValid = false;
                        return false;
                    }

                    if (name === 'email' && form.id !== 'reset-form') {
                        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
                        if (!emailRegex.test(value)) {
                            errorMsg = 'Please enter a valid email address.';
                            input.focus();
                            isValid = false;
                            return false;
                        }
                    }

                    if (name === 'newPassword' || name === 'password') {
                        if (value.length < 6) {
                            errorMsg = 'Password must be at least 6 characters long.';
                            input.focus();
                            isValid = false;
                            return false;
                        }
                    }

                    if (name === 'confirmPassword') {
                        const password =
                            form.querySelector('input[name="newPassword"]')?.value.trim() ||
                            form.querySelector('input[name="password"]').value.trim();
                        if (value !== password) {
                            errorMsg = 'Passwords do not match.';
                            input.focus();
                            isValid = false;
                            return false;
                        }
                    }
                });

                selects.forEach((select) => {
                    if (!select.value && select.hasAttribute('required')) {
                        errorMsg = `Please select a ${select.name}.`;
                        select.focus();
                        isValid = false;
                        return false;
                    }
                });

                if (!isValid) {
                    errorDiv.textContent = errorMsg;
                    errorDiv.classList.add('error-message');
                    form.insertBefore(errorDiv, form.querySelector('button'));
                    return;
                }

                const formData = new FormData(form);
                // Reset form must not trust client email — server uses reset session
                if (form.id === 'reset-form') {
                    formData.delete('email');
                }

                try {
                    const response = await fetch(form.action, {
                        method: 'POST',
                        body: formData,
                        credentials: 'same-origin',
                    });
                    const result = await response.json();
                    if (response.ok) {
                        localStorage.removeItem('userEmail');
                        if (form.id === 'login-form') {
                            window.location.href = '/home';
                        } else if (form.id === 'signup-form') {
                            window.location.href = '/login';
                        } else if (form.id === 'reset-form') {
                            window.location.href = '/login';
                        }
                    } else {
                        errorDiv.textContent = result.message || 'Request failed';
                        errorDiv.classList.add('error-message');
                        form.insertBefore(errorDiv, form.querySelector('button'));
                    }
                } catch (error) {
                    console.error('Error during form submission:', error);
                    errorDiv.textContent = 'An error occurred. Please try again.';
                    errorDiv.classList.add('error-message');
                    form.insertBefore(errorDiv, form.querySelector('button'));
                }
            });
        }
    });

    const editProfessionSelect = document.getElementById('edit-profession');
    const editProfessionSubfield = document.getElementById('edit-profession-subfield');
    const editStudyFieldInput = document.getElementById('edit-studyField');
    const editJobRoleInput = document.getElementById('edit-jobRole');
    const editOtherProfessionInput = document.getElementById('edit-otherProfession');

    if (editProfessionSelect && editProfessionSubfield) {
        editProfessionSelect.addEventListener('change', () => {
            editStudyFieldInput.style.display = 'none';
            editJobRoleInput.style.display = 'none';
            editOtherProfessionInput.style.display = 'none';
            editProfessionSubfield.style.display = 'none';

            if (editProfessionSelect.value === 'student') {
                editProfessionSubfield.style.display = 'block';
                editStudyFieldInput.style.display = 'block';
                editStudyFieldInput.setAttribute('required', 'true');
                editJobRoleInput.removeAttribute('required');
                editOtherProfessionInput.removeAttribute('required');
            } else if (editProfessionSelect.value === 'employee') {
                editProfessionSubfield.style.display = 'block';
                editJobRoleInput.style.display = 'block';
                editJobRoleInput.setAttribute('required', 'true');
                editStudyFieldInput.removeAttribute('required');
                editOtherProfessionInput.removeAttribute('required');
            } else if (editProfessionSelect.value === 'other') {
                editProfessionSubfield.style.display = 'block';
                editOtherProfessionInput.style.display = 'block';
                editOtherProfessionInput.setAttribute('required', 'true');
                editStudyFieldInput.removeAttribute('required');
                editJobRoleInput.removeAttribute('required');
            } else {
                editStudyFieldInput.removeAttribute('required');
                editJobRoleInput.removeAttribute('required');
                editOtherProfessionInput.removeAttribute('required');
            }
        });
    }
});
