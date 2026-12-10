import winston from "winston";

const logger = winston.createLogger({
    level:'http',
    format:winston.format.combine(
        winston.format.timestamp(),
        winston.format.json(),
        winston.format.prettyPrint()
    ),
    transports:[
        new winston.transports.Console(),
        new winston.transports.File({filename:'error.log',level:'error'}),
        new winston.transports.File({filename:'combine.log'}),
    ],
});
export default logger