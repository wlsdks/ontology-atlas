import { EarlierConversation, type EarlierConversationProps } from './EarlierConversation';
import { TaskConversation, type TaskConversationProps } from './TaskConversation';

type ConversationProps = ({ is: 'earlier' } & EarlierConversationProps) | ({ is: 'task' } & TaskConversationProps);

/** Both are loaded as one, so a conversation whose agent is opened again is never blank as one takes the other's place. */
export default function Conversation(props: ConversationProps) {
  return props.is === 'earlier' ? <EarlierConversation {...props} /> : <TaskConversation {...props} />;
}
