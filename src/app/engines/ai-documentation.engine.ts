import { logger } from '../../utils/logger';
import Configuration from '../configuration';

export interface AiDocContext {
    name: string;
    type: string; // 'method', 'property', 'class'
    sourceCode: string; // The implementation code
    decorators?: string[];
    enclosingClass?: string;
    description?: string; // Current description if any (partial)
}

export class AiDocumentationEngine {
    private static instance: AiDocumentationEngine;
    private queue: { context: AiDocContext; ref: any }[] = [];
    private apiUrl: string;
    private apiKey: string;
    private model: string;
    private enabled: boolean = false;

    private constructor() { }

    public static getInstance() {
        if (!AiDocumentationEngine.instance) {
            AiDocumentationEngine.instance = new AiDocumentationEngine();
        }
        return AiDocumentationEngine.instance;
    }

    public init() {
        console.log('DEBUG: AiDocumentationEngine.init() called');
        console.log('DEBUG: Configuration.mainData.aiJsdoc inside init:', Configuration.mainData.aiJsdoc);
        if (Configuration.mainData.aiJsdoc) {
            this.enabled = true;
            const provider = process.env.COMPODOC_AI_PROVIDER || 'openai';
            this.apiKey = process.env.COMPODOC_AI_API_KEY || '';
            this.model = process.env.COMPODOC_AI_MODEL;

            switch (provider.toLowerCase()) {
                case 'groq':
                    this.apiUrl = process.env.COMPODOC_AI_API_URL || 'https://api.groq.com/openai/v1/chat/completions';
                    this.model = this.model || 'llama3-8b-8192';
                    break;
                case 'gemini':
                    this.apiUrl = process.env.COMPODOC_AI_API_URL || 'https://generativelanguage.googleapis.com/v1beta/models';
                    this.model = this.model || 'gemini-1.5-pro-latest';
                    break;
                case 'openai':
                default:
                    this.apiUrl = process.env.COMPODOC_AI_API_URL || 'https://api.openai.com/v1/chat/completions';
                    this.model = this.model || 'gpt-3.5-turbo';
                    break;
            }

            if (!this.apiKey) {
                logger.warn('AI JSDoc generation enabled but COMPODOC_AI_API_KEY is missing. AI features might fail.');
            }
            logger.info(`AI Documentation Engine initialized. Provider: ${provider}, Model: ${this.model}`);
        }
    }

    public addToQueue(context: AiDocContext, ref: any) {
        if (this.enabled) {
            this.queue.push({ context, ref });
        }
    }

    public async processQueue() {
        if (!this.enabled || this.queue.length === 0) {
            return;
        }

        logger.info(`Processing ${this.queue.length} items with AI JSDoc Engine...`);

        let count = 0;
        for (const item of this.queue) {
            count++;
            if (count % 10 === 0) {
                logger.info(`AI Progress: ${count}/${this.queue.length}`);
            }
            try {
                const generatedDoc = await this.generateJsDoc(item.context);
                if (generatedDoc) {
                    item.ref.description = generatedDoc;
                    item.ref.rawdescription = generatedDoc;
                    item.ref.jsdoctags = [{
                        tagName: { text: 'generated' },
                        comment: 'by AI'
                    }];
                }
            } catch (error) {
                logger.error(`Failed to generate JSDoc for ${item.context.name}:`, error);
            }
        }
        logger.info('AI JSDoc generation completed.');
        this.queue = [];
    }

    private async generateJsDoc(context: AiDocContext): Promise<string | null> {
        const prompt = this.buildPrompt(context);
        const provider = process.env.COMPODOC_AI_PROVIDER || 'openai';

        try {
            if (provider.toLowerCase() === 'gemini') {
                return this.callGemini(prompt);
            } else {
                return this.callOpenAiCompatible(prompt);
            }
        } catch (e) {
            logger.error('Error calling AI API:', e);
            return null;
        }
    }

    private async callGemini(prompt: string): Promise<string | null> {
        const url = `${this.apiUrl}/${this.model}:generateContent?key=${this.apiKey}`;
        const response = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                contents: [{
                    parts: [{ text: `You are an expert documentation generator for Typescript and Angular/NestJS projects. Generate a concise JSDoc description for the following code. Return ONLY the description text.\n\n${prompt}` }]
                }]
            })
        });
        if (!response.ok) throw new Error(`Gemini API Error: ${response.statusText}`);
        const data: any = await response.json();
        return data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || null;
    }

    private async callOpenAiCompatible(prompt: string): Promise<string | null> {
        const response = await fetch(this.apiUrl, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${this.apiKey}`
            },
            body: JSON.stringify({
                model: this.model,
                messages: [
                    {
                        role: 'system',
                        content: 'You are an expert documentation generator for Typescript and Angular/NestJS projects. Generate a concise JSDoc description for the provided code. Return ONLY the description text, no JSDoc tags like @param or @returns unless crucial, and no markdown code blocks.'
                    },
                    {
                        role: 'user',
                        content: prompt
                    }
                ],
                temperature: 0.3,
                max_tokens: 150
            })
        });

        if (!response.ok) {
            throw new Error(`API Error: ${response.statusText}`);
        }

        const data: any = await response.json();
        const content = data.choices?.[0]?.message?.content;
        return content ? content.trim() : null;
    }

    private buildPrompt(context: AiDocContext): string {
        let prompt = `Generate documentation for the following ${context.type}:\n`;
        prompt += `Name: ${context.name}\n`;
        if (context.enclosingClass) {
            prompt += `Class: ${context.enclosingClass}\n`;
        }
        if (context.decorators && context.decorators.length > 0) {
            prompt += `Decorators: ${context.decorators.join(', ')}\n`;
        }
        prompt += `\nCode:\n${context.sourceCode}\n`;

        return prompt;
    }
}

export default AiDocumentationEngine.getInstance();
