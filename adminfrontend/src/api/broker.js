import api from './axios'
import useSessionStore from "../store/sessionStore";

//fetch all vendor
export const getAllVendor = async () => {
  const res = await api.get("/vendors/vendors/");
  return res.data;
}
// get product by vendor
// includeCompanyGroup: also the items that are linked to the supplier's company group (most items are linked to the
// company group, not to one supplier)
export const getproductbyVendor = async (vendorId, { includeCompanyGroup = false } = {}) => {
  const res = await api.get(`/product/products/by-vendor`, {
    params: {
      vendor: vendorId,
      ...(includeCompanyGroup ? { include_company_group: 1 } : {}),
    }
  });
  return res.data;
}
export const addBrokerPtnr = async (payload) =>{
        const { currentOrgId } = useSessionStore.getState();

    const res =  await api.post('/brokers/broker/',payload,{
      params: { organisation: currentOrgId },
        headers: {
            "Content-Type": "multipart/form-data",
        },
    });
    return res.data;
}


export const getBrokerAll = async () =>{
    const {currentOrgId} = useSessionStore.getState();

    const res =  await api.get(`/brokers/broker/`,
        {
            params: { organisation: currentOrgId }, 
        }
    );
    return res.data;
}

export const getBrokerById = async (id) => {
  const { currentOrgId } = useSessionStore.getState();

  const res = await api.get(`/brokers/broker/${id}/`, {
    params: { organisation: currentOrgId },
  });

  return res.data;
};

export const updateBrokerById = async (id, payload) => {
  const { currentOrgId } = useSessionStore.getState();

  const res = await api.patch(
    `/brokers/broker/${id}/`,
    payload,
    {
      params: { organisation: currentOrgId },
      headers: {
        "Content-Type": "multipart/form-data",
      },
    }
  );

  return res.data;
};
// pasword send button api 
export const sendBrokerPassword = async (id) => {
  return request({
    url: `/brokers/${id}/send-password/`,
    method: "POST",
  });
};

export const deleteBrokerById = async (id) => {
  const { currentOrgId } = useSessionStore.getState();
  const res = await api.delete(`/brokers/broker/${id}/`, {
    params: { organisation: currentOrgId },
  });
  return res.data;
};