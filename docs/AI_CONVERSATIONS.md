# Saved AI conversations

The research chat keeps its exchanges in the browser by default. Tick **Save conversations on the Trading Core** in AI Workspace to keep them, so you can reopen them later. The choice is remembered in this browser.

- **Where:** MySQL on the Trading Core only (`ai_conversations`, `ai_conversation_turns`, migration 038). Saved conversations are never sent to the AI server or anywhere else. Only the separate **Remember this conversation** option sends recent exchanges to your paired AI server, as before.
- **What is kept:** your question (up to 2,000 characters) and the answer's text (up to 20,000 characters), model name, fallback flag, output warnings, the prompt-injection flag and the context scope name. The private research snapshot sent with a context question is not stored.
- **Limits:** 200 conversations, 100 exchanges each. Each conversation is titled from its first question and can be renamed.
- **Reopen and delete:** the Saved conversations list opens a conversation back into the chat, and continues it when you ask another question. **Delete** removes it and all its exchanges. **New chat** starts a new conversation.
- **API:** `GET /api/ai/conversations`, `GET /api/ai/conversations/:id`, `POST /api/ai/conversations/turn` (`{conversationId|null, question, answer}`), `POST /api/ai/conversations/:id/rename`, `POST /api/ai/conversations/:id/remove`.
- Answers are model output: they are shown as untrusted text and never act on anything.
