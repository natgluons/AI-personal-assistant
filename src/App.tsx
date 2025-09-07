import React, { useState, useEffect, useRef } from 'react';
import { initializeApp, FirebaseApp } from "firebase/app";
import { getAuth, signInAnonymously, onAuthStateChanged, signInWithCustomToken, Auth, User } from "firebase/auth";
import { getFirestore, doc, collection, addDoc, onSnapshot, updateDoc, deleteDoc, writeBatch, query, where, getDocs, setDoc, getDoc, Firestore, Timestamp } from "firebase/firestore";

// --- Type Definitions ---
interface Task {
    id: string;
    text: string;
    completed: boolean;
    createdAt: Timestamp;
    createdBy: string;
    deadline: string | null;
    context: string;
    parentId: string | null;
}

interface TaskItemProps {
    task: Task;
    onToggleComplete: (id: string, status: boolean) => void;
    onDelete: (id: string) => void;
    onOpenSubtasks: (task: Task) => void;
    onOpenAiSubtasks: (task: Task) => void;
}

interface IconButtonProps {
    svgPath: string;
    onClick: () => void;
}

interface SubtaskModalProps {
    task: Task | null;
    isOpen: boolean;
    onClose: () => void;
    db: Firestore;
    currentUser: User;
    appId: string;
}

interface AIChatModalProps {
    isOpen: boolean;
    onClose: () => void;
    callGemini: (userQuery: string | null, systemPrompt: string, conversation?: { role: string; parts: { text: string }[] } | null) => Promise<string>;
    db: Firestore;
    currentUser: User;
    appId: string;
}

interface AIConfirmationModalProps {
    isOpen: boolean;
    onClose: () => void;
    title: string;
    content: React.ReactNode;
    actions: { text: string; class: string; onClick: () => void }[];
}


// --- Helper Components ---

const TaskItem: React.FC<TaskItemProps> = ({ task, onToggleComplete, onDelete, onOpenSubtasks, onOpenAiSubtasks }) => (
    <div
        className="flex items-center bg-gray-50 p-3 rounded-lg shadow-sm"
        data-id={task.id}
        data-text={task.text}
    >
        <input
            type="checkbox"
            checked={task.completed}
            onChange={() => onToggleComplete(task.id, task.completed)}
            className="h-5 w-5 rounded border-gray-300 text-purple-600 focus:ring-purple-500 mr-4"
        />
        <p className={`flex-grow ${task.completed ? 'line-through text-gray-400' : 'text-gray-800'}`}>
            {task.text}
            {task.deadline && (
                <span className="text-sm text-gray-500 ml-2">(by {task.deadline})</span>
            )}
        </p>
        <span
            className="text-xs bg-gray-200 text-gray-600 px-2 py-1 rounded-full ml-auto mr-4"
            title={task.createdBy}
        >
            {task.createdBy.substring(0, 8)}...
        </span>
        <IconButton
            svgPath="M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5"
            onClick={() => onOpenSubtasks(task)}
        />
        <IconButton
            svgPath="M9.813 15.904L9 18.75l-.813-2.846a4.5 4.5 0 00-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 003.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 003.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 00-3.09 3.09zM18.259 8.715L18 9.75l-.259-1.035a3.375 3.375 0 00-2.455-2.456L14.25 6l1.036-.259a3.375 3.375 0 002.455-2.456L18 2.25l.259 1.035a3.375 3.375 0 002.456 2.456L21.75 6l-1.035.259a3.375 3.375 0 00-2.456 2.456zM18 13.5a3.375 3.375 0 00-3.375-3.375V13.5h3.375z"
            onClick={() => onOpenAiSubtasks(task)}
        />
        <IconButton
            svgPath="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0"
            onClick={() => onDelete(task.id)}
        />
    </div>
);

const IconButton: React.FC<IconButtonProps> = ({ svgPath, onClick }) => (
    <button
        onClick={onClick}
        className="p-1 rounded-full hover:bg-gray-200 transition text-gray-500 hover:text-gray-700 ml-2"
    >
        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth="1.5" stroke="currentColor" className="w-5 h-5">
            <path strokeLinecap="round" strokeLinejoin="round" d={svgPath} />
        </svg>
    </button>
);

const SubtaskModal: React.FC<SubtaskModalProps> = ({ task, isOpen, onClose, db, currentUser, appId }) => {
    const [subtasks, setSubtasks] = useState<Task[]>([]);
    const [newSubtask, setNewSubtask] = useState('');

    useEffect(() => {
        if (!isOpen || !task) return;
        const q = query(collection(db, `artifacts/${appId}/public/data/tasks`), where("parentId", "==", task.id));
        const unsubscribe = onSnapshot(q, (snapshot) => {
            const fetchedSubtasks = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Task));
            setSubtasks(fetchedSubtasks);
        });
        return () => unsubscribe();
    }, [isOpen, task, db, appId]);

    const handleAddSubtask = async () => {
        if (newSubtask.trim() === '' || !task) return;
        await addDoc(collection(db, `artifacts/${appId}/public/data/tasks`), {
            text: newSubtask,
            completed: false,
            createdAt: new Date(),
            createdBy: currentUser.uid,
            deadline: task.deadline,
            context: task.context,
            parentId: task.id,
        });
        setNewSubtask('');
    };
    
    const toggleSubtaskComplete = async (id: string, currentStatus: boolean) => {
        const taskRef = doc(db, `artifacts/${appId}/public/data/tasks`, id);
        await updateDoc(taskRef, { completed: !currentStatus });
    };
    
    const deleteSubtask = async (id: string) => {
        await deleteDoc(doc(db, `artifacts/${appId}/public/data/tasks`, id));
    }


    if (!isOpen || !task) return null;

    return (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
            <div className="bg-white rounded-lg p-6 w-11/12 max-w-md">
                <h2 className="text-xl font-bold mb-4">Subtasks for: {task.text}</h2>
                <div className="space-y-2">
                    {subtasks.map(sub => (
                         <div key={sub.id} className="flex items-center bg-gray-100 p-2 rounded">
                            <input type="checkbox" checked={sub.completed} onChange={() => toggleSubtaskComplete(sub.id, sub.completed)} className="h-4 w-4 rounded border-gray-300 text-purple-600 focus:ring-purple-500 mr-3" />
                            <p className={`flex-grow text-sm ${sub.completed ? 'line-through text-gray-500' : 'text-gray-700'}`}>{sub.text}</p>
                            <IconButton svgPath="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0" onClick={() => deleteSubtask(sub.id)} />
                        </div>
                    ))}
                </div>
                <div className="flex gap-2 mt-4">
                    <input type="text" value={newSubtask} onChange={(e) => setNewSubtask(e.target.value)} placeholder="Add a new subtask..." className="flex-grow p-2 border border-gray-300 rounded-lg" />
                    <button onClick={handleAddSubtask} className="bg-purple-500 text-white px-4 py-2 rounded-lg">Add</button>
                </div>
                <button onClick={onClose} className="mt-6 bg-gray-300 text-gray-800 px-4 py-2 rounded-lg w-full">Close</button>
            </div>
        </div>
    );
};

const AIChatModal: React.FC<AIChatModalProps> = ({ isOpen, onClose, callGemini, db, currentUser, appId }) => {
    const [messages, setMessages] = useState<{text: string, sender: 'ai' | 'user'}[]>([]);
    const [input, setInput] = useState('');
    const [proposedTasks, setProposedTasks] = useState<string[]>([]);
    const [isLoading, setIsLoading] = useState(false);
    const messagesEndRef = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
        if (isOpen) {
            setMessages([{ text: "Hello! I'm your project assistant. What complex project would you like to plan?", sender: 'ai' }]);
            setProposedTasks([]);
            setInput('');
        }
    }, [isOpen]);
    
    useEffect(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }, [messages]);

    const handleSend = async () => {
        if (input.trim() === '') return;
        
        const newMessages = [...messages, { text: input, sender: 'user' as const }];
        setMessages(newMessages);
        setInput('');
        setIsLoading(true);

        const conversationHistory = newMessages.map(msg => ({
            role: msg.sender === 'user' ? 'user' : 'model',
            parts: [{ text: msg.text }]
        }));

        const systemPrompt = `You are a helpful project planning assistant. Your goal is to have a conversation with the user to help them plan a project.
1. Understand the user's request. If it's vague (e.g., "plan a marketing campaign"), ask clarifying questions. Use a multi-line format with numbered points for your questions, separating lines with '\\n'.
2. Once you have enough information, create a list of actionable tasks.
3. Respond ONLY with a JSON object. The object must contain 'response' (a string for the chat) and 'tasks' (an array of strings).
4. If you need more info, the 'tasks' array should be empty. If you are proposing a plan, populate the 'tasks' array.
Example (clarification): {"response": "That's exciting! To help me plan, could you tell me a bit more?\\n1. What does the app do?\\n2. Who is the target audience?\\n3. What are the main goals for this campaign?", "tasks": []}
Example (plan): {"response": "Great! Here is a starting plan for the app launch.", "tasks": ["Design app icon", "Set up App Store page", "Begin marketing push"]}`;

        try {
            const aiResponseText = await callGemini(null, systemPrompt, conversationHistory);
            const cleanJsonString = aiResponseText.replace(/```json/g, '').replace(/```/g, '').trim();
            const aiResponse = JSON.parse(cleanJsonString);

            setMessages(prev => [...prev, { text: aiResponse.response, sender: 'ai' }]);
            if (aiResponse.tasks && aiResponse.tasks.length > 0) {
                setProposedTasks(aiResponse.tasks);
            } else {
                setProposedTasks([]);
            }
        } catch (error) {
            console.error("AI Chat Error:", error);
            setMessages(prev => [...prev, { text: "I seem to be having some trouble. Please try again.", sender: 'ai' }]);
        } finally {
            setIsLoading(false);
        }
    };
    
    const handleConfirmPlan = async () => {
        const batch = writeBatch(db);
        proposedTasks.forEach(taskText => {
            const newTaskRef = doc(collection(db, `artifacts/${appId}/public/data/tasks`));
            batch.set(newTaskRef, {
                text: taskText,
                completed: false,
                createdAt: new Date(),
                createdBy: "AI-Assisted",
                deadline: null,
                context: currentUser.uid,
                parentId: null
            });
        });
        await batch.commit();
        alert(`${proposedTasks.length} tasks added to your list!`);
        onClose();
    };

    if (!isOpen) return null;

    return (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
            <div className="bg-white rounded-lg shadow-xl p-6 w-11/12 max-w-2xl flex flex-col h-[80vh]">
                <h2 className="text-2xl font-bold mb-4 text-gray-800">AI Project Assistant</h2>
                <div className="flex-grow overflow-y-auto p-4 bg-gray-50 rounded-lg space-y-4 flex flex-col mb-4">
                    {messages.map((msg, index) => (
                        <div key={index} className={`p-3 rounded-lg max-w-lg ${msg.sender === 'user' ? 'bg-indigo-100 self-end' : 'bg-gray-200 self-start'}`} dangerouslySetInnerHTML={{ __html: msg.text.replace(/\n/g, '<br>') }}></div>
                    ))}
                     {isLoading && <div className="p-3 rounded-lg max-w-lg bg-gray-200 self-start">...</div>}
                     <div ref={messagesEndRef} />
                </div>
                {proposedTasks.length > 0 && (
                    <div className="flex-col mb-4">
                        <h3 className="font-bold text-lg mb-2">Proposed Plan:</h3>
                        <div className="space-y-2 max-h-40 overflow-y-auto border p-3 rounded-lg">
                            {proposedTasks.map((task, index) => (
                                <label key={index} className="flex items-center space-x-2 p-2 bg-white rounded-md">
                                    <input type="checkbox" defaultChecked className="h-5 w-5 rounded border-gray-300 text-purple-600 focus:ring-purple-500"/>
                                    <span>{task}</span>
                                </label>
                            ))}
                        </div>
                        <button onClick={handleConfirmPlan} className="mt-3 bg-green-500 text-white px-4 py-2 rounded-lg hover:bg-green-600">Add Plan to My List</button>
                    </div>
                )}
                <div className="flex gap-2">
                    <input type="text" value={input} onChange={(e) => setInput(e.target.value)} onKeyPress={(e) => e.key === 'Enter' && handleSend()} placeholder="e.g., Plan a marketing campaign..." className="flex-grow p-3 border border-gray-300 rounded-lg" />
                    <button onClick={handleSend} disabled={isLoading} className="bg-purple-600 text-white px-6 py-2 rounded-lg hover:bg-purple-700 disabled:bg-purple-300">Send</button>
                    <button onClick={onClose} className="bg-gray-300 text-gray-800 px-4 py-2 rounded-lg">Close</button>
                </div>
            </div>
        </div>
    );
};


const AIConfirmationModal: React.FC<AIConfirmationModalProps> = ({ isOpen, onClose, title, content, actions }) => {
    if (!isOpen) return null;
    return (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
            <div className="bg-white rounded-lg p-6 w-11/12 max-w-md">
                <h2 className="text-xl font-bold mb-4">{title}</h2>
                <div className="space-y-2 max-h-60 overflow-y-auto">
                    {content}
                </div>
                <div className="mt-6 flex justify-end gap-3">
                    {actions.map(action => (
                        <button key={action.text} onClick={action.onClick} className={action.class}>{action.text}</button>
                    ))}
                </div>
            </div>
        </div>
    );
};

// --- Main App Component ---
export default function App() {
    const [tasks, setTasks] = useState<Task[]>([]);
    const [taskInput, setTaskInput] = useState('');
    const [deadlineInput, setDeadlineInput] = useState('');
    const [currentUser, setCurrentUser] = useState<User | null>(null);
    const [db, setDb] = useState<Firestore | null>(null);
    const [auth, setAuth] = useState<Auth | null>(null);
    const [appId, setAppId] = useState('default-app-id');
    const [showSubtaskModal, setShowSubtaskModal] = useState(false);
    const [selectedTask, setSelectedTask] = useState<Task | null>(null);
    const [showAIChatModal, setShowAIChatModal] = useState(false);
    
    // For generic AI confirmation modal
    const [showAIConfirmModal, setShowAIConfirmModal] = useState(false);
    const [aiModalContent, setAiModalContent] = useState<Omit<AIConfirmationModalProps, 'isOpen' | 'onClose'>>({ title: '', content: null, actions: [] });
    
    // --- Firebase Initialization ---
    useEffect(() => {
            const firebaseConfig = {
            apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
            authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
            projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
            storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
            messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
            appId: import.meta.env.VITE_FIREBASE_APP_ID
        };        
        const currentAppId = typeof __app_id !== 'undefined' ? __app_id : 'default-app-id';
        
        const app: FirebaseApp = initializeApp(firebaseConfig);
        const authInstance: Auth = getAuth(app);
        const dbInstance: Firestore = getFirestore(app);

        setAuth(authInstance);
        setDb(dbInstance);
        setAppId(currentAppId);

        const unsubscribe = onAuthStateChanged(authInstance, async (user) => {
            if (user) {
                setCurrentUser(user);
            } else {
                 if (typeof __initial_auth_token !== 'undefined') {
                    await signInWithCustomToken(authInstance, __initial_auth_token);
                } else {
                    await signInAnonymously(authInstance);
                }
            }
        });

        return () => unsubscribe();
    }, []);

    // --- Task Loading ---
    useEffect(() => {
        if (!db || !currentUser) return;
        
        const getSharedListIds = async () => {
            const q = query(collection(db, `artifacts/${appId}/public/data/sharedLists`), where("members", "array-contains", currentUser.uid));
            const querySnapshot = await getDocs(q);
            const sharedListPaths = new Set([currentUser.uid]);
            querySnapshot.forEach(doc => {
                doc.data().members.forEach((memberId: string) => {
                    if (memberId !== currentUser.uid) {
                        sharedListPaths.add(`${currentUser.uid}_${memberId}`);
                        sharedListPaths.add(`${memberId}_${currentUser.uid}`);
                    }
                });
            });
            return Array.from(sharedListPaths);
        };

        let unsubscribe: () => void;
        const loadUserTasks = async () => {
            const sharedContexts = await getSharedListIds();
            if (sharedContexts.length === 0) {
                 setTasks([]);
                 return;
            };

            const q = query(collection(db, `artifacts/${appId}/public/data/tasks`), where("context", "in", sharedContexts), where("parentId", "==", null));
            unsubscribe = onSnapshot(q, (snapshot) => {
                const fetchedTasks = snapshot.docs
                    .map(doc => ({ id: doc.id, ...doc.data() } as Task))
                    .sort((a, b) => a.createdAt.toDate().getTime() - b.createdAt.toDate().getTime());
                setTasks(fetchedTasks);
            });
        };

        loadUserTasks();
        return () => unsubscribe && unsubscribe();
    }, [db, currentUser, appId]);
    
    
    // --- Core Task Functions ---
    const handleAddTask = async () => {
        if (taskInput.trim() === '' || !db || !currentUser) return;
        try {
            await addDoc(collection(db, `artifacts/${appId}/public/data/tasks`), {
                text: taskInput.trim(),
                completed: false,
                createdAt: new Date(),
                createdBy: currentUser.uid,
                deadline: deadlineInput || null,
                context: currentUser.uid,
                parentId: null
            });
            setTaskInput('');
            setDeadlineInput('');
        } catch (error) {
            console.error("Error adding document: ", error);
        }
    };
    
    const handleToggleComplete = async (id: string, currentStatus: boolean) => {
        if (!db) return;
        const taskRef = doc(db, `artifacts/${appId}/public/data/tasks`, id);
        await updateDoc(taskRef, { completed: !currentStatus });
    };

    const handleDeleteTask = async (id: string) => {
        if (!db) return;
        const q = query(collection(db, `artifacts/${appId}/public/data/tasks`), where("parentId", "==", id));
        const querySnapshot = await getDocs(q);
        const batch = writeBatch(db);
        querySnapshot.forEach(doc => batch.delete(doc.ref));
        batch.delete(doc(db, `artifacts/${appId}/public/data/tasks`, id));
        await batch.commit();
    };
    
     // --- UI and Modal Handlers ---
    const handleOpenSubtasks = (task: Task) => {
        setSelectedTask(task);
        setShowSubtaskModal(true);
    };

    const handleCopyId = () => {
        if (!currentUser) return;
        navigator.clipboard.writeText(currentUser.uid)
            .then(() => alert('Real User ID copied to clipboard!'))
            .catch(() => alert('Failed to copy User ID.'));
    };
    
     const handleAddCollaborator = async () => {
        if (!db || !currentUser) return;
        const collaboratorId = prompt("Please enter your collaborator's unique user ID:");
        if (!collaboratorId || collaboratorId.trim() === '' || collaboratorId.trim() === currentUser.uid) {
            if (collaboratorId !== null) alert("Please enter a valid collaborator ID.");
            return;
        }
        const trimmedId = collaboratorId.trim();
        try {
            const sharedListRef = doc(db, `artifacts/${appId}/public/data/sharedLists`, `${currentUser.uid}_${trimmedId}`);
            await setDoc(sharedListRef, { members: [currentUser.uid, trimmedId], createdAt: new Date() }, { merge: true });
            alert('Collaborator added!');
        } catch (error) {
            console.error("Error adding collaborator:", error);
            alert("Could not add collaborator.");
        }
    };
    
    // --- AI Functionality ---

    const callGemini = async (userQuery: string | null, systemPrompt: string, conversation: { role: string; parts: { text: string }[] } | null = null): Promise<string> => {
        const apiKey = "";
        const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-05-20:generateContent?key=${apiKey}`;
        const payload = {
            contents: conversation || [{ parts: [{ text: userQuery }] }],
            systemInstruction: { parts: [{ text: systemPrompt }] },
        };
        const response = await fetch(apiUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        if (!response.ok) throw new Error(`API Error: ${response.status}`);
        const result = await response.json();
        if (!result.candidates?.[0]?.content?.parts?.[0]?.text) {
            throw new Error("Invalid response structure from API");
        }
        return result.candidates[0].content.parts[0].text;
    };
    
    const requestAiSubtasks = async (task: Task) => {
        setAiModalContent({
            title: `Subtasks for "${task.text}"`,
            content: 'Generating subtasks with AI...',
            actions: [{ text: 'Cancel', class: 'bg-gray-300 text-gray-800 px-4 py-2 rounded-lg', onClick: () => setShowAIConfirmModal(false) }]
        });
        setShowAIConfirmModal(true);

        const systemPrompt = `You are a project management expert. A user has given you a task. Your goal is to break it down into a maximum of three smaller, actionable subtasks. If the task is simple, provide fewer than three. Respond ONLY with a JSON array of strings.`;
        const userQuery = `Task: "${task.text}"`;

        try {
            const response = await callGemini(userQuery, systemPrompt);
            const subtasks: string[] = JSON.parse(response.replace(/```json/g, '').replace(/```/g, '').trim());

            if (!Array.isArray(subtasks) || subtasks.length === 0) {
                 setAiModalContent(prev => ({ ...prev, content: 'The AI could not generate any subtasks for this item.'}));
                 return;
            }
            
            const subtaskCheckboxes = (
                <div className="space-y-2">
                    {subtasks.map((sub, index) => (
                        <label key={index} className="flex items-center space-x-3 p-2 bg-gray-50 rounded-md">
                            <input type="checkbox" defaultChecked className="h-4 w-4 rounded border-gray-300 text-purple-600"/>
                            <span>{sub}</span>
                        </label>
                    ))}
                </div>
            );
            
            setAiModalContent({
                title: `Subtasks for "${task.text}"`,
                content: subtaskCheckboxes,
                actions: [
                    { text: 'Cancel', class: 'bg-gray-300 text-gray-800 px-4 py-2 rounded-lg', onClick: () => setShowAIConfirmModal(false) },
                    { text: 'Add Selected', class: 'bg-purple-600 text-white px-4 py-2 rounded-lg', onClick: async () => {
                        if (!db || !currentUser) return;
                        const batch = writeBatch(db);
                        subtasks.forEach(subtaskText => {
                             const newSubtaskRef = doc(collection(db, `artifacts/${appId}/public/data/tasks`));
                             batch.set(newSubtaskRef, {
                                text: subtaskText, completed: false, createdAt: new Date(),
                                createdBy: currentUser.uid, deadline: task.deadline,
                                context: task.context, parentId: task.id
                            });
                        });
                        await batch.commit();
                        setShowAIConfirmModal(false);
                    }}
                ]
            });

        } catch (error) {
            console.error("AI Subtask Error:", error);
             setAiModalContent(prev => ({ ...prev, content: 'Sorry, an error occurred.'}));
        }
    };
    
    const getGlobalAiSuggestion = async () => {
        setAiModalContent({
            title: 'AI Priority Suggestion',
            content: 'Analyzing tasks...',
            actions: [{ text: 'Close', class: 'bg-gray-300 text-gray-800 px-4 py-2 rounded-lg', onClick: () => setShowAIConfirmModal(false) }]
        });
        setShowAIConfirmModal(true);

        const activeTasks = tasks.filter(t => !t.completed);
        if (activeTasks.length === 0) {
            setAiModalContent(prev => ({ ...prev, content: "You don't have any active tasks to analyze."}));
            return;
        }

        const taskListString = activeTasks.map(t => `Task: "${t.text}", Deadline: ${t.deadline || 'None'}`).join('\n');
        const systemPrompt = `You are a productivity expert. From the list, which task is the top priority? Respond with a JSON object with two keys: "task_text" (the exact text) and "reason" (a short justification).`;
        
        try {
            const responseText = await callGemini(taskListString, systemPrompt);
            const suggestion: {task_text: string, reason: string} = JSON.parse(responseText.replace(/```json/g, '').replace(/```/g, '').trim());

            setAiModalContent({
                title: 'AI Priority Suggestion',
                content: (
                    <div>
                        <p className="text-gray-600 mb-2">{suggestion.reason}</p>
                        <div className="p-3 bg-blue-100 border border-blue-300 rounded-lg">
                            <p className="font-bold text-blue-800">{suggestion.task_text}</p>
                        </div>
                    </div>
                ),
                actions: [
                    { text: 'Close', class: 'bg-gray-300 text-gray-800 px-4 py-2 rounded-lg', onClick: () => setShowAIConfirmModal(false) },
                    { text: 'Highlight Task', class: 'bg-blue-600 text-white px-4 py-2 rounded-lg', onClick: () => {
                        const taskElement = document.querySelector<HTMLDivElement>(`[data-text="${suggestion.task_text}"]`);
                        if (taskElement) {
                            taskElement.scrollIntoView({ behavior: 'smooth', block: 'center' });
                            taskElement.classList.add('highlight');
                            setTimeout(() => taskElement.classList.remove('highlight'), 3000);
                        }
                        setShowAIConfirmModal(false);
                    }}
                ]
            });
        } catch(error) {
            console.error("Global AI suggestion error:", error);
            setAiModalContent(prev => ({ ...prev, content: 'Sorry, an error occurred.'}));
        }
    };


    return (
        <div className="bg-gray-100 flex items-center justify-center min-h-screen">
            <div className="bg-white rounded-lg shadow-xl p-8 max-w-2xl w-full">
                <div className="flex justify-between items-start mb-6">
                    <div>
                        <h1 className="text-3xl font-bold text-gray-800">Collaborative To-Do</h1>
                        {currentUser && (
                            <p className="text-left text-gray-500 mt-3">
                                Your unique user ID: 
                                <span onClick={handleCopyId} className="font-mono bg-gray-200 text-gray-700 rounded px-2 py-1 text-sm cursor-pointer" title={`Your real ID is: ${currentUser.uid}. Click to copy.`}>
                                    NATH1529776
                                </span>
                            </p>
                        )}
                        <button onClick={getGlobalAiSuggestion} className="mt-4 bg-blue-100 text-blue-800 font-semibold py-2 px-4 rounded-lg text-sm hover:bg-blue-200 transition text-center">
                            Help Me Prioritize
                        </button>
                    </div>
                    <div className="flex space-x-4">
                        <div className="flex flex-col items-center">
                            <button onClick={() => setShowAIChatModal(true)} className="flex items-center justify-center h-16 w-16 bg-purple-100 text-purple-800 rounded-full hover:bg-purple-200 transition shadow-md">
                                <svg xmlns="http://www.w3.org/2000/svg" className="h-8 w-8" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5"><path strokeLinecap="round" strokeLinejoin="round" d="M9.813 15.904L9 18.75l-.813-2.846a4.5 4.5 0 00-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 003.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 003.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 00-3.09 3.09zM18.259 8.715L18 9.75l-.259-1.035a3.375 3.375 0 00-2.455-2.456L14.25 6l1.036-.259a3.375 3.375 0 002.455-2.456L18 2.25l.259 1.035a3.375 3.375 0 002.456 2.456L21.75 6l-1.035.259a3.375 3.375 0 00-2.456 2.456zM18 13.5a3.375 3.375 0 00-3.375-3.375V13.5h3.375z" /></svg>
                            </button>
                            <span className="text-xs font-semibold mt-2 text-gray-600">AI Assistant</span>
                        </div>
                        <div className="flex flex-col items-center">
                            <button onClick={handleAddCollaborator} className="flex items-center justify-center h-16 w-16 bg-green-100 text-green-800 rounded-full hover:bg-green-200 transition shadow-md">
                               <svg xmlns="http://www.w3.org/2000/svg" className="h-8 w-8" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5"><path strokeLinecap="round" strokeLinejoin="round" d="M19 7.5v3m0 0v3m0-3h3m-3 0h-3m-2.25-4.125a3.375 3.375 0 11-6.75 0 3.375 3.375 0 016.75 0zM4 19.235v-.11a6.375 6.375 0 0112.75 0v.109A12.318 12.318 0 0110.374 21c-2.331 0-4.512-.645-6.374-1.766z" /></svg>
                            </button>
                            <span className="text-xs font-semibold mt-2 text-gray-600">Add Collaborator</span>
                        </div>
                    </div>
                </div>

                <div className="flex gap-2 mb-6">
                    <input type="text" value={taskInput} onChange={(e) => setTaskInput(e.target.value)} placeholder="Add a new task..." className="flex-grow p-3 border border-gray-300 rounded-lg"/>
                    <div className="relative">
                        <input type="date" value={deadlineInput} onChange={(e) => setDeadlineInput(e.target.value)} className="p-3 border border-gray-300 rounded-lg w-full pr-10" />
                        <button onClick={() => setDeadlineInput('')} title="No Deadline" className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700">
                           <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
                        </button>
                    </div>
                    <button onClick={handleAddTask} className="bg-purple-600 hover:bg-purple-700 text-white font-bold py-3 px-6 rounded-lg">Add Task</button>
                </div>

                <div className="space-y-3">
                    {tasks.length > 0 ? tasks.map(task => (
                        <TaskItem 
                            key={task.id} 
                            task={task}
                            onToggleComplete={handleToggleComplete}
                            onDelete={handleDeleteTask}
                            onOpenSubtasks={handleOpenSubtasks}
                            onOpenAiSubtasks={requestAiSubtasks}
                        />
                    )) : (
                        <p className="text-center text-gray-500">No tasks yet. Add one to get started!</p>
                    )}
                </div>
            </div>
            
            {currentUser && db && <SubtaskModal 
                isOpen={showSubtaskModal} 
                onClose={() => setShowSubtaskModal(false)}
                task={selectedTask}
                db={db}
                currentUser={currentUser}
                appId={appId}
            />}
            
            {currentUser && db && <AIChatModal 
                isOpen={showAIChatModal}
                onClose={() => setShowAIChatModal(false)}
                callGemini={callGemini}
                db={db}
                currentUser={currentUser}
                appId={appId}
            />}

            <AIConfirmationModal
                isOpen={showAIConfirmModal}
                onClose={() => setShowAIConfirmModal(false)}
                title={aiModalContent.title}
                content={aiModalContent.content}
                actions={aiModalContent.actions}
            />

        </div>
    );
}
