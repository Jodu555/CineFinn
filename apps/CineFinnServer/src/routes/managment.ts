import { errorDefinitions, errors, type ApiErrorCode } from '@cinefinn/types/shared';
import { ApiError } from '../apiErrors.js';
import type { CallJobResponse, JobType } from '@cinefinn/types/models/system';
import { Role } from '@cinefinn/types/models/user';
import { Hono, type Context } from 'hono';
import { jobsTable } from '../database.js';
import { crawl } from '../job/crawler.js';
import { generatePreviewImages } from '../job/images.js';
import { Job } from '../job/Job.js';
import { authFullMiddleware, type AuthedVars } from '../middleware/auth.js';
import { checkForUpdates } from '../sockets/scraper.socket.js';
import { generateJobID } from '../utils/IdGenerators.js';
import { tryCatch } from '@cinefinn/utilities/tryCatch';



interface JobRegister {
    minimumRole: number;
    callFunction: (job: Job) => Promise<void>;
}

const jobRegistry: Record<JobType, JobRegister> = {
    crawl: {
        minimumRole: Role.Mod,
        callFunction: crawl,
    },
    generatePreviewImages: {
        minimumRole: Role.Admin,
        callFunction: generatePreviewImages,
    },
    'checkForUpdates-old': {
        minimumRole: Role.Admin,
        callFunction: (job) => checkForUpdates(job, false),
    },
    'checkForUpdates-smart': {
        minimumRole: Role.Mod,
        callFunction: (job) => checkForUpdates(job, true),
    },
};

async function checkIfRunning(type: string) {
    const jobs = await jobsTable.get();
    for (const job of jobs) {
        if (job.type == type) {
            if (job.finished_at == 0 && job.failed_at == 0) {
                return true;
            }
        }
    }
}


function jobError(code: ApiErrorCode): CallJobResponse {
    return { error: true, code, message: errorDefinitions[code].message };
}

export async function callJob(type: JobType, blocking = false): Promise<CallJobResponse> {

    const jobRegister = jobRegistry[type];
    if (jobRegister == undefined) {
        return jobError(errors.E_JOB_NOT_FOUND);
    }

    if (await checkIfRunning(type)) {
        return jobError(errors.E_JOB_ALREADY_RUNNING);
    }
    const jobUUID = generateJobID();
    await jobsTable.create({
        UUID: jobUUID,
        type,
        data: {
        },
        result: {},
        logs: [],
        failed_at: 0,
        finished_at: 0,
    });
    const dbJob = await jobsTable.getOne({ UUID: jobUUID });
    if (dbJob == undefined) {
        //WHAT: This should never happen
        return jobError(errors.E_JOB_FAILED);
    }
    const job = Job.fromDB(dbJob);

    const onJobError = async (error: Error) => {
        console.log(`Job Processing ERROR: ${error}`);
        await job.log(`Job Processing ERROR: ${error}`);
        await job.fail();
    };

    if (blocking === true) {

        const { data: result, error } = await tryCatch.withError<Error>()(() => jobRegister.callFunction(job));

        if (error) {
            await onJobError(error);
            return jobError(errors.E_JOB_FAILED);
        }

        return {
            error: false,
            message: 'Job started',
            jobUUID: job.UUID,
        };


    } else {
        jobRegister.callFunction(job)
            .catch(onJobError);
        return {
            error: false,
            message: 'Job started',
            jobUUID: job.UUID,
        };

    }
}

async function handleJobHonoContext(type: JobType, c: Context<AuthedVars>) {
    const jobCallResponse = await callJob(type);
    if (jobCallResponse.error) {
        if (jobCallResponse.code === errors.E_JOB_ALREADY_RUNNING || jobCallResponse.code === errors.E_JOB_FAILED) {
            throw new ApiError(jobCallResponse.code, { jobType: type });
        }
        throw new ApiError(jobCallResponse.code);
    } else {
        return c.json(jobCallResponse);
    }
}

const router = new Hono()
    .get('/jobs/info', authFullMiddleware((user) => user.role >= Role.Mod), async (c) => {
        const jobs = await jobsTable.get();
        return c.json(jobs.filter(job => {
            return jobRegistry[job.type as JobType]?.minimumRole <= c.get('credentials').user.role;
        }));
    })
    .delete('/jobs/delete/:UUID', authFullMiddleware((user) => user.role >= Role.Mod), async (c) => {
        const jobUUID = c.req.param('UUID');
        const job = await jobsTable.getOne({ UUID: jobUUID });
        if (job == undefined) {
            throw new ApiError(errors.E_JOB_NOT_FOUND, { jobUUID });
        }
        await jobsTable.delete({ UUID: jobUUID });
        return c.json({
            message: 'Job deleted',
        });
    })
    .get('/job/crawl', authFullMiddleware((user) => user.role >= jobRegistry.crawl.minimumRole), async (c) => {
        return await handleJobHonoContext('crawl', c);
    })
    .get('/job/generatePreviewImages', authFullMiddleware((user) => user.role >= jobRegistry.generatePreviewImages.minimumRole), async (c) => {
        return await handleJobHonoContext('generatePreviewImages', c);
    })
    .get('/job/checkForUpdates-smart', authFullMiddleware((user) => user.role >= jobRegistry['checkForUpdates-smart'].minimumRole), async (c) => {
        return await handleJobHonoContext('checkForUpdates-smart', c);
    })
    .get('/job/checkForUpdates-old', authFullMiddleware((user) => user.role >= jobRegistry['checkForUpdates-old'].minimumRole), async (c) => {
        return await handleJobHonoContext('checkForUpdates-old', c);
    });

export { router as managmentRouter };
