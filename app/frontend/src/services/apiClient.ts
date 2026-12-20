import { IHrCopilotService, mockService } from './mockService';

// 单行切换点：后续接入 FastAPI 真后端时，替换为 HttpHrCopilotService 即可，UI 组件零改动
export const apiClient: IHrCopilotService = mockService;
