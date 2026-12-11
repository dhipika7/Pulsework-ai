import {io} from "socketAuth.io-client"
const socket = io(import.meta.env.VITE_API_URL,{
    autoConnect:false,
    auth:{
        token: localStorage.getItem("token")
    }
})
export default socket