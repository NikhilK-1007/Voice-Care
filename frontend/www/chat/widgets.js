/**
 * VoiceCare Chat Feature — Safe UI Widgets & Markdown Renderer
 */

window.VOICECARE_CHAT_WIDGETS = (() => {
  function escapeHtml(text) {
    return String(text || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /**
   * Minimal XSS-safe markdown renderer (bold, italic, inline code, lists, line breaks).
   */
  function renderMarkdown(raw) {
    let html = escapeHtml(raw);
    html = html.replace(/`([^`]+)`/g, '<code class="vc-chat-code">$1</code>');
    html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    html = html.replace(/\*([^*\n]+)\*/g, '<em>$1</em>');

    const lines = html.split('\n');
    const out = [];
    let inList = false;

    for (const line of lines) {
      const listMatch = line.match(/^\s*[-*]\s+(.*)$/);
      if (listMatch) {
        if (!inList) {
          out.push('<ul class="vc-chat-list">');
          inList = true;
        }
        out.push(`<li>${listMatch[1]}</li>`);
      } else {
        if (inList) {
          out.push('</ul>');
          inList = false;
        }
        if (line.trim() === '') {
          out.push('<div class="vc-chat-spacer"></div>');
        } else {
          out.push(`<p>${line}</p>`);
        }
      }
    }
    if (inList) out.push('</ul>');
    return out.join('');
  }

  function formatTime(iso) {
    try {
      const d = new Date(iso);
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch {
      return '';
    }
  }

  function buildMessageElement(msg, { isLastAssistant, streaming, onRegenerate, onRetry }) {
    const row = document.createElement('div');
    row.className = `vc-chat-row ${msg.role === 'user' ? 'is-user' : 'is-assistant'}`;
    row.setAttribute('data-msg-id', msg.id);

    const bubble = document.createElement('div');
    bubble.className = `vc-chat-bubble ${msg.role === 'user' ? 'is-user' : 'is-assistant'}`;
    if (msg.status === 'error') bubble.classList.add('is-error');

    const content = document.createElement('div');
    content.className = 'vc-chat-content';
    if (msg.role === 'assistant') {
      content.innerHTML = msg.content
        ? renderMarkdown(msg.content)
        : '<span class="vc-chat-typing" aria-label="Assistant is typing"><i></i><i></i><i></i></span>';
    } else {
      content.textContent = msg.content;
    }
    bubble.appendChild(content);

    if (msg.ticket && msg.ticket.ticketId) {
      const badge = document.createElement('div');
      badge.className = 'vc-chat-ticket-badge';
      badge.innerHTML = `<strong>Ticket ${escapeHtml(msg.ticket.ticketId)}</strong> · Status: ${escapeHtml(msg.ticket.status)} · Severity: ${escapeHtml(msg.ticket.severity)}`;
      bubble.appendChild(badge);
    }

    const meta = document.createElement('div');
    meta.className = 'vc-chat-meta';
    const time = document.createElement('span');
    time.textContent = formatTime(msg.createdAt);
    meta.appendChild(time);

    if (msg.status === 'stopped') {
      const stopped = document.createElement('span');
      stopped.textContent = ' · Stopped';
      meta.appendChild(stopped);
    }

    if (msg.status === 'error' && typeof onRetry === 'function') {
      const retryBtn = document.createElement('button');
      retryBtn.type = 'button';
      retryBtn.className = 'vc-chat-inline-action';
      retryBtn.textContent = 'Retry';
      retryBtn.setAttribute('aria-label', 'Retry sending message');
      retryBtn.addEventListener('click', () => onRetry(msg));
      meta.appendChild(retryBtn);
    } else if (msg.role === 'assistant' && msg.content && !streaming) {
      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'vc-chat-inline-action';
      copyBtn.textContent = 'Copy';
      copyBtn.setAttribute('aria-label', 'Copy reply');
      copyBtn.addEventListener('click', () => {
        navigator.clipboard?.writeText(msg.content).then(() => {
          copyBtn.textContent = 'Copied';
          setTimeout(() => { copyBtn.textContent = 'Copy'; }, 1200);
        }).catch(() => {});
      });
      meta.appendChild(copyBtn);

      if (isLastAssistant && !msg.toolExecuted && typeof onRegenerate === 'function') {
        const regenBtn = document.createElement('button');
        regenBtn.type = 'button';
        regenBtn.className = 'vc-chat-inline-action';
        regenBtn.textContent = 'Regenerate';
        regenBtn.setAttribute('aria-label', 'Regenerate assistant reply');
        regenBtn.addEventListener('click', () => onRegenerate(msg));
        meta.appendChild(regenBtn);
      }
    }

    bubble.appendChild(meta);
    row.appendChild(bubble);
    return row;
  }

  function buildBugSummaryCard(draft, deviceInfo, { editing, onConfirm, onEditToggle, onSaveEdit, onCancel, onPickScreenshot }) {
    const card = document.createElement('div');
    card.className = 'vc-chat-summary-card';
    card.setAttribute('role', 'region');
    card.setAttribute('aria-label', 'Bug report summary');

    if (editing) {
      card.innerHTML = `
        <h4 class="vc-chat-summary-title">Edit bug report</h4>
        <label class="vc-chat-field-label">What happened
          <textarea class="vc-chat-field-input" data-field="whatHappened" rows="2">${escapeHtml(draft.whatHappened)}</textarea>
        </label>
        <label class="vc-chat-field-label">Expected result
          <input class="vc-chat-field-input" data-field="expectedResult" type="text" value="${escapeHtml(draft.expectedResult)}" />
        </label>
        <label class="vc-chat-field-label">Steps
          <textarea class="vc-chat-field-input" data-field="steps" rows="2">${escapeHtml(draft.steps)}</textarea>
        </label>
        <label class="vc-chat-field-label">Frequency
          <input class="vc-chat-field-input" data-field="frequency" type="text" value="${escapeHtml(draft.frequency)}" />
        </label>
        <div class="vc-chat-summary-actions">
          <button type="button" class="btn btn-primary btn-sm vc-chat-target" data-action="save-edit">Save</button>
          <button type="button" class="btn btn-quiet btn-sm vc-chat-target" data-action="cancel-edit">Back</button>
        </div>
      `;
      card.querySelector('[data-action="save-edit"]').addEventListener('click', () => {
        onSaveEdit({
          whatHappened: card.querySelector('[data-field="whatHappened"]').value.trim(),
          expectedResult: card.querySelector('[data-field="expectedResult"]').value.trim(),
          steps: card.querySelector('[data-field="steps"]').value.trim(),
          frequency: card.querySelector('[data-field="frequency"]').value.trim()
        });
      });
      card.querySelector('[data-action="cancel-edit"]').addEventListener('click', () => onEditToggle(false));
      return card;
    }

    const screenshotLabel = draft.screenshot
      ? `Attached: ${escapeHtml(draft.screenshot.name)}`
      : 'No screenshot attached';

    card.innerHTML = `
      <h4 class="vc-chat-summary-title">Review bug report</h4>
      <dl class="vc-chat-summary-dl">
        <dt>What happened</dt><dd>${escapeHtml(draft.whatHappened || '—')}</dd>
        <dt>Expected</dt><dd>${escapeHtml(draft.expectedResult || "I don't know")}</dd>
        <dt>Steps</dt><dd>${escapeHtml(draft.steps || "I don't know")}</dd>
        <dt>Frequency</dt><dd>${escapeHtml(draft.frequency || "I don't know")}</dd>
        <dt>Device info</dt><dd>${escapeHtml(`v${deviceInfo.appVersion} · ${deviceInfo.deviceModel} · ${deviceInfo.osVersion}`)}</dd>
        <dt>Screenshot</dt><dd>${screenshotLabel}</dd>
      </dl>
      <div class="vc-chat-attach-row">
        <label class="vc-chat-chip vc-chat-target" role="button" tabindex="0">
          Add screenshot
          <input type="file" accept="image/png,image/jpeg,image/webp" class="hidden" data-action="screenshot" />
        </label>
      </div>
      <div class="vc-chat-summary-actions">
        <button type="button" class="btn btn-primary btn-sm vc-chat-target" data-action="confirm">Confirm</button>
        <button type="button" class="btn btn-secondary btn-sm vc-chat-target" data-action="edit">Edit</button>
        <button type="button" class="btn btn-quiet btn-sm vc-chat-target" data-action="cancel">Cancel</button>
      </div>
    `;

    card.querySelector('[data-action="confirm"]').addEventListener('click', onConfirm);
    card.querySelector('[data-action="edit"]').addEventListener('click', () => onEditToggle(true));
    card.querySelector('[data-action="cancel"]').addEventListener('click', onCancel);
    card.querySelector('[data-action="screenshot"]').addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (file) onPickScreenshot(file);
    });
    return card;
  }

  return {
    escapeHtml,
    renderMarkdown,
    buildMessageElement,
    buildBugSummaryCard
  };
})();
