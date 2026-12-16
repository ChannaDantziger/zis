import { VisuallyHidden } from '@mantine/core';

export function ChatBubble({ author, text }: { author: 'assistant' | 'user'; text: string }) {
  return <div className="admin-chat-row" data-author={author}>
    {author === 'assistant' && <svg width="36" height="36" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <circle cx="24" cy="24" r="24" fill="#fff0d9"/>
      <g stroke="#493a37" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round">
        <rect x="5" y="26" width="6" height="8" rx="3" fill="#e19d66"/>
        <rect x="37" y="26" width="6" height="8" rx="3" fill="#e19d66"/>
        <rect x="9" y="19" width="30" height="22" rx="8" fill="#9bd7c6"/>
        <path d="M14 21v-5a5 5 0 0 1 1-10 5 5 0 0 1 3 1 7 7 0 0 1 12 0 5 5 0 1 1 4 9v5z" fill="#fffdf7"/>
        <path d="M15 17h18m-12-4-1-3m7 3 1-3" fill="none" stroke="#ba9b80"/>
        <path d="M20 34q4 5 8 0" fill="none"/>
      </g>
      <g fill="#393432"><circle cx="17" cy="28" r="2.3"/><circle cx="31" cy="28" r="2.3"/></g>
      <g fill="#e89682"><ellipse cx="14" cy="33" rx="2" ry="1.3"/><ellipse cx="34" cy="33" rx="2" ry="1.3"/></g>
    </svg>}
    <div className="admin-chat-bubble" data-author={author}>
      <VisuallyHidden>{author === 'user' ? 'את: ' : 'עוזר AI: '}</VisuallyHidden>{text}
    </div>
  </div>;
}
