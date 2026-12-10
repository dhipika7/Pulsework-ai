import {io} from "socketAuth.io-client"
const socket = io("http://localhost:3000",{
    autoConnect:false,
    auth:{
        token: localStorage.getItem("token")
    }
})
export default socket