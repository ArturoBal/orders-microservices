import 'dotenv/config';
import * as joi from 'joi';

interface EnvVars {
    PORT: number,
    NATS_SERVERS: string[],
    DB_HOST: string,
    DB_PORT: number,
    DB_USERNAME: string,
    DB_PASSWORD: string,
    DB_NAME: string,
}


const envsSchema = joi.object({
    PORT: joi.number().required(),
    NATS_SERVERS: joi.array().items(joi.string()).required(),
    DB_HOST: joi.string().required(),
    DB_PORT: joi.number().required(),
    DB_USERNAME: joi.string().required(),
    DB_PASSWORD: joi.string().required(),
    DB_NAME: joi.string().required(),
}).unknown(true);


const { error, value } = envsSchema.validate({
    ...process.env,
    NATS_SERVERS: process.env.NATS_SERVERS?.split(','),
    DB_PORT: Number(process.env.DB_PORT),
});

if (error) {
    throw new Error(`Config validation error: ${error}`);
}

const envsVars: EnvVars = value;

export const envs = {
    port: envsVars.PORT,
    natsServers: envsVars.NATS_SERVERS,
    database: {
        host: envsVars.DB_HOST,
        port: envsVars.DB_PORT,
        username: envsVars.DB_USERNAME,
        password: envsVars.DB_PASSWORD,
        name: envsVars.DB_NAME,
    },
};