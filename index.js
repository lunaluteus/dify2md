/**
 * Dify2MD - Dify Chat History to Markdown Converter
 * JavaScript functions for converting JSON chat data to Markdown format
 */

let messageTimer;

function showError(message) {
    showMessage('errorMessage', message);
}

function showSuccess(message) {
    showMessage('successMessage', message);
}

function showMessage(id, message) {
    hideMessage();
    const messageDiv = document.getElementById(id);
    messageDiv.textContent = message;
    messageDiv.style.display = 'block';

    messageTimer = setTimeout(() => {
        messageDiv.classList.add('fade-out');
        messageTimer = setTimeout(hideMessage, 350);
    }, 2000);
}

function hideMessage() {
    clearTimeout(messageTimer);
    const errorDiv = document.getElementById('errorMessage');
    const successDiv = document.getElementById('successMessage');

    errorDiv.style.display = 'none';
    successDiv.style.display = 'none';
    errorDiv.classList.remove('fade-out');
    successDiv.classList.remove('fade-out');
}

function findLatestMessage(messages) {
    const parentIds = new Set(messages.map(message => message.parent_message_id));
    const branchEnds = messages.filter(message => !parentIds.has(message.id));
    const candidates = branchEnds.length ? branchEnds : messages;
    const latestTimestamped = candidates.reduce((latest, message) => {
        const timestamp = message.created_at;
        // Dify returns the newest messages first, so keep the first candidate on ties.
        if (Number.isFinite(timestamp) && (!latest || timestamp > latest.created_at)) {
            return message;
        }
        return latest;
    }, null);
    return latestTimestamped ?? candidates[candidates.length - 1];
}

function linkLegacyMessages(messages) {
    const legacy = messages.filter(message => message.parent_message_id === '00000000-0000-0000-0000-000000000000');
    if (!legacy.length) return messages;

    // Dify chains legacy turns from oldest to newest. Its API returns ties newest first.
    legacy.reverse().sort((a, b) => (a.created_at ?? 0) - (b.created_at ?? 0));
    const previousByConversation = new Map();
    const parents = new Map();
    for (const message of legacy) {
        parents.set(message.id, previousByConversation.get(message.conversation_id) ?? null);
        previousByConversation.set(message.conversation_id, message.id);
    }

    return messages.map(message => parents.has(message.id)
        ? { ...message, parent_message_id: parents.get(message.id) }
        : message);
}

function findConversationChain(messages, startMessageId = null) {
    if (!messages || messages.length === 0) {
        return [];
    }

    const linkedMessages = linkLegacyMessages(messages);
    const messageMap = new Map(linkedMessages.map(message => [message.id, message]));
    const selectedId = startMessageId?.trim();
    let currentMessage = selectedId ? messageMap.get(selectedId) : findLatestMessage(linkedMessages);
    if (!currentMessage) {
        throw new Error(`Message with ID "${startMessageId}" not found`);
    }

    const conversation = [];
    const visited = new Set();
    while (currentMessage) {
        if (visited.has(currentMessage)) {
            throw new Error('Conversation has a loop in its message links');
        }
        visited.add(currentMessage);
        conversation.push(currentMessage);
        const parentId = currentMessage.parent_message_id;
        currentMessage = parentId ? messageMap.get(parentId) : undefined;
    }

    return conversation.reverse();
}

function formatMessageToMarkdown(message, userLabel, aiLabel) {
    const formattedParts = [];

    if (message.query && message.query.trim()) {
        formattedParts.push(`**${userLabel}:**\n\n${message.query}`);
    }

    if (message.answer && message.answer.trim()) {
        formattedParts.push(`**${aiLabel}:**\n\n${message.answer}`);
    }

    return formattedParts.join('\n\n');
}

function convertToMarkdown() {
    const jsonInput = document.getElementById('jsonInput').value.trim();
    const markdownOutput = document.getElementById('markdownOutput');
    const copyBtn = document.getElementById('copyBtn');
    const partialExportNotice = document.getElementById('partialExportNotice');

    markdownOutput.replaceChildren();
    delete markdownOutput.dataset.markdown;
    partialExportNotice.hidden = true;
    copyBtn.style.display = 'none';

    if (!jsonInput) {
        showError('Please enter JSON data');
        return;
    }

    try {
        const chatData = JSON.parse(jsonInput);
        
        if (!chatData.data || !Array.isArray(chatData.data)) {
            showError('JSON format error: missing data array');
            return;
        }

        const messages = chatData.data;
        if (messages.length === 0) {
            showError('No chat messages found');
            return;
        }

        // Get custom names and starting message ID
        const userNameInput = document.getElementById('userName');
        const aiNameInput = document.getElementById('aiName');
        const messageIdInput = document.getElementById('messageId');
        const userLabel = userNameInput.value.trim() || 'User';
        const aiLabel = aiNameInput.value.trim() || 'AI';
        const startMessageId = messageIdInput.value.trim();

        // Convert to markdown
        const conversation = findConversationChain(messages, startMessageId);
        
        if (conversation.length === 0) {
            showError('Unable to build valid conversation chain');
            return;
        }

        const markdownParts = ['# Chat History\n'];

        conversation.forEach(message => {
            const formattedMessage = formatMessageToMarkdown(message, userLabel, aiLabel);
            if (formattedMessage) {
                markdownParts.push(formattedMessage);
            }
        });

        // Join without separators (no --- lines)
        const markdownContent = markdownParts.join('\n\n');
        
        // Convert markdown to HTML for display
        const htmlContent = markdownToHtml(markdownContent);
        markdownOutput.innerHTML = htmlContent;
        
        // Store the raw markdown for copying
        markdownOutput.dataset.markdown = markdownContent;
        const missingParent = Boolean(conversation[0].parent_message_id);
        partialExportNotice.textContent = missingParent
            ? 'An earlier message in this conversation is missing from the supplied JSON.'
            : 'Dify has more messages available. This export only includes messages from the supplied page.';
        partialExportNotice.hidden = !missingParent && chatData.has_more !== true;
        
        copyBtn.style.display = 'block';
        showSuccess(`Successfully converted ${conversation.length} messages`);

    } catch (error) {
        showError('JSON parsing error: ' + error.message);
    }
}

function escapeHtml(text) {
    return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

function renderMarkdownProse(markdown) {
    return escapeHtml(markdown)
        .replace(/^# (.+)$/gm, '<h1>$1</h1>')
        .replace(/^## (.+)$/gm, '<h2>$1</h2>')
        .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
        .replace(/\n\n/g, '</p><p>')
        .replace(/^(.+)$/gm, '<p>$1</p>')
        .replace(/<p><h/g, '<h')
        .replace(/<\/h([1-6])><\/p>/g, '</h$1>')
        .replace(/<p><\/p>/g, '');
}

function markdownToHtml(markdown) {
    const openingFence = /^( {0,3})(`{3,}|~{3,})([^\r\n]*)(?:\r?\n|$)/gm;
    const parts = [];
    let position = 0;
    let opening;

    while ((opening = openingFence.exec(markdown)) !== null) {
        const [, indent, marker, info] = opening;
        if (marker[0] === '`' && info.includes('`')) continue;

        const closingFence = new RegExp(`^ {0,3}${marker[0]}{${marker.length},}[ \\t]*(?:\\r?\\n|$)`, 'gm');
        const codeStart = openingFence.lastIndex;
        closingFence.lastIndex = codeStart;
        const closing = closingFence.exec(markdown);
        let code = markdown.slice(codeStart, closing?.index ?? markdown.length);
        if (indent.length) {
            code = code.replace(new RegExp(`^ {1,${indent.length}}`, 'gm'), '');
        }

        parts.push(renderMarkdownProse(markdown.slice(position, opening.index)));
        parts.push(`<pre><code>${escapeHtml(code)}</code></pre>`);
        position = closing ? closingFence.lastIndex : markdown.length;
        openingFence.lastIndex = position;
    }

    parts.push(renderMarkdownProse(markdown.slice(position)));
    return parts.join('');
}

function copyUsingSelection(markdownContent) {
    const focusedElement = document.activeElement;
    const textArea = document.createElement('textarea');
    textArea.value = markdownContent;
    textArea.readOnly = true;
    textArea.style.position = 'fixed';
    textArea.style.opacity = '0';
    document.body.appendChild(textArea);
    try {
        textArea.select();
        return document.execCommand('copy');
    } catch {
        return false;
    } finally {
        textArea.remove();
        if (focusedElement instanceof HTMLElement) {
            focusedElement.focus({ preventScroll: true });
        }
    }
}

async function copyToClipboard() {
    const markdownOutput = document.getElementById('markdownOutput');
    const markdownContent = markdownOutput.dataset.markdown;
    
    if (!markdownContent) {
        showError('No content to copy');
        return;
    }

    try {
        await navigator.clipboard.writeText(markdownContent);
    } catch {
        if (!copyUsingSelection(markdownContent)) {
            showError('Unable to copy Markdown to the clipboard');
            return;
        }
    }

    showSuccess('Markdown content copied to clipboard');
}

function swapNames() {
    const userNameInput = document.getElementById('userName');
    const aiNameInput = document.getElementById('aiName');
    
    // Swap the values
    const temp = userNameInput.value;
    userNameInput.value = aiNameInput.value;
    aiNameInput.value = temp;
    
    // Clear previous output to indicate re-conversion is needed
    const copyBtn = document.getElementById('copyBtn');
    copyBtn.style.display = 'none';
}

function clearMessageId() {
    const messageIdInput = document.getElementById('messageId');
    messageIdInput.value = '';
    
    // Clear previous output to indicate re-conversion is needed
    const copyBtn = document.getElementById('copyBtn');
    copyBtn.style.display = 'none';
}

// Event listeners to be attached when DOM is loaded
document.addEventListener('DOMContentLoaded', function() {
    // Allow Ctrl+Enter to trigger conversion
    document.getElementById('jsonInput').addEventListener('keydown', function(e) {
        if (e.ctrlKey && e.key === 'Enter') {
            convertToMarkdown();
        }
    });

    // Clear outputs when input changes
    document.getElementById('jsonInput').addEventListener('input', function() {
        const copyBtn = document.getElementById('copyBtn');
        copyBtn.style.display = 'none';
    });

    // Clear outputs when names change
    document.getElementById('userName').addEventListener('input', function() {
        const copyBtn = document.getElementById('copyBtn');
        copyBtn.style.display = 'none';
    });

    document.getElementById('aiName').addEventListener('input', function() {
        const copyBtn = document.getElementById('copyBtn');
        copyBtn.style.display = 'none';
    });

    // Clear outputs when message ID changes
    document.getElementById('messageId').addEventListener('input', function() {
        const copyBtn = document.getElementById('copyBtn');
        copyBtn.style.display = 'none';
    });
});
