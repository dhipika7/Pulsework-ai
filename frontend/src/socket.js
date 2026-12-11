import {io} from "socketAuth.io-client"
import { API_URL } from "./config";

const socket = io(API_URL,{
    autoConnect:false,
    auth:{
        token: localStorage.getItem("token")
    }
})
export default socket