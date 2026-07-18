'use strict';

import { api } from './api.js';
import {
  state,
  $,
  showStatus,
  ACCEPTED_EXTENSIONS,
  ACCEPT_ATTR,
  escapeHtml,
} from './state.js';
import { trackJob } from './jobs.js';
import { refreshLibrary } from './library.js';

function extensionOf(name) {
  const i = name.lastIndexOf('.');
  return i >= 0 ? name.slice(i).toLowerCase() : '';
}

function filterFiles(fileList) {
  return Array.from(fileList || []).filter((f) =>
    ACCEPTED_EXTENSIONS.includes(extensionOf(f.name))
  );
}

function updateUploadUI(uploading) {
  const uploadArea = $('upload-area');
  if (!uploadArea) return;
  const uploadButton = uploadArea.querySelector('.upload-button');
  const uploadText = uploadArea.querySelector('.upload-text');
  state.isUploading = uploading;
  if (uploading) {
    uploadButton.innerHTML = '<div class="loading-spinner"></div> Uploading...';
    uploadText.replaceChildren();
    const strong = document.createElement('strong');
    strong.textContent = 'Uploading files...';
    uploadText.append(strong, document.createElement('br'), document.createTextNode('Please wait'));
    uploadArea.style.pointerEvents = 'none';
    uploadArea.style.opacity = '0.7';
  } else {
    uploadButton.innerHTML = '<i class="fas fa-cloud-upload-alt"></i> Choose Files';
    uploadText.replaceChildren();
    const strong = document.createElement('strong');
    strong.textContent = 'Drop study files here';
    uploadText.append(strong, document.createElement('br'), document.createTextNode('PDF, DOCX, PPTX, XLSX, TXT, MD, HTML, CSV, images, EPUB'));
    uploadArea.style.pointerEvents = 'auto';
    uploadArea.style.opacity = '1';
  }
}

function renderQueuedFiles(files) {
  const fileList = $('file-list');
  if (!fileList) return;
  fileList.replaceChildren();
  files.forEach((file) => {
    const item = document.createElement('div');
    item.className = 'file-item';
    const icon = document.createElement('span');
    icon.className = 'file-icon';
    icon.innerHTML = '<i class="fas fa-file"></i>';
    const name = document.createElement('span');
    name.textContent = file.name || file.filename || String(file);
    item.append(icon, name);
    fileList.appendChild(item);
  });
}

export async function handleFiles(fileList) {
  const files = filterFiles(fileList);
  if (!files.length) {
    showStatus('Unsupported file type. Use PDF/DOCX/PPTX/XLSX/TXT/MD/HTML/CSV/image/EPUB.', 'error');
    return;
  }
  if (files.length > 20) {
    showStatus('Maximum 20 files per upload.', 'error');
    return;
  }

  updateUploadUI(true);
  renderQueuedFiles(files);

  const formData = new FormData();
  files.forEach((f) => formData.append('files', f));
  if (state.selectedCollectionId) {
    formData.append('collection_id', state.selectedCollectionId);
  }

  try {
    showStatus('Uploading… jobs will process in the background.', 'info');
    const result = await api('/documents/upload', { method: 'POST', body: formData });
    const jobs = result.jobs || [];
    const jobIds = result.job_ids || [];
    showStatus(`Queued ${result.documents?.length || files.length} file(s) for processing.`, 'success');
    if (jobs.length) {
      jobs.forEach((job) => {
        const jobId = job.job_id || job.id;
        if (jobId) trackJob(jobId, job);
      });
    } else {
      jobIds.forEach((jobId) => trackJob(jobId, { id: jobId }));
    }
    if (result.failures?.length) {
      showStatus(`${result.failures.length} file(s) failed validation.`, 'error');
    }
    await refreshLibrary();
    const failedDocs = (result.documents || []).filter((d) => String(d.status).toLowerCase() === 'failed');
    if (failedDocs.length) {
      showStatus(
        `Processing failed for: ${failedDocs.map((d) => d.filename).join(', ')}. Open Library and click Reindex.`,
        'error'
      );
    }
  } catch (err) {
    console.error(err);
    showStatus(err.message || 'Upload failed', 'error');
  } finally {
    updateUploadUI(false);
    const input = $('file-input');
    if (input) input.value = '';
  }
}

export function bindUpload() {
  const uploadArea = $('upload-area');
  const fileInput = $('file-input');
  if (!uploadArea || !fileInput) return;

  fileInput.setAttribute('accept', ACCEPT_ATTR);

  uploadArea.addEventListener('click', () => {
    if (!state.isUploading) fileInput.click();
  });
  uploadArea.addEventListener('dragover', (e) => {
    e.preventDefault();
    uploadArea.classList.add('dragover');
  });
  uploadArea.addEventListener('dragleave', () => uploadArea.classList.remove('dragover'));
  uploadArea.addEventListener('drop', (e) => {
    e.preventDefault();
    uploadArea.classList.remove('dragover');
    if (!state.isUploading) handleFiles(e.dataTransfer.files);
  });
  fileInput.addEventListener('change', (e) => {
    if (!state.isUploading) handleFiles(e.target.files);
  });
}

// silence unused in some builds
void escapeHtml;
